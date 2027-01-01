/** v84: Standalone strictly READ-ONLY Python 3 Atlas Collector script (Auvik-style Phase 1).
 *  Runs on a laptop, jumpbox, or VM INSIDE a network you own/authorize—never inside the browser.
 *  Discovers devices & L2/L3 links via SNMPv2c (snmpwalk) and/or read-only SSH `show` commands,
 *  and exports a `network-atlas-collector-v1` JSON snapshot you drop into Network Atlas: File ▸ Import live network… */

export const COLLECTOR_FILENAME='atlas-collector.py';

export const ATLAS_COLLECTOR_SCRIPT=`#!/usr/bin/env python3
"""Network Atlas — Read-Only Live Network Collector (v1)

Discovers devices, interfaces, VLANs, and LLDP/CDP links on a network YOU own or have
explicit written authorization to inspect, and writes a JSON snapshot for:
  Network Atlas -> File -> Import live network... -> Collector JSON

STRICTLY READ-ONLY:
  - Uses ONLY SNMP GET/WALK (sysName, sysDescr, ifDescr, LLDP-MIB, CISCO-CDP-MIB, IP-MIB)
    and/or read-only SSH 'show' commands. Never enters config mode; never modifies any device.
  - Requires --confirm-authorized on every run. Never run against unauthorized or Meta
    production networks without formal approval.

Examples:
  # 1) SNMPv2c discovery starting from seed switch(es) (requires net-snmp 'snmpwalk' on PATH):
  python3 atlas-collector.py --confirm-authorized --mode snmp --seeds 192.168.10.1,192.168.10.2 \\
      --community readonly --out discovered-network.atlas-collector.json

  # 2) Read-only SSH discovery (uses system 'ssh' client; runs only 'show' commands):
  python3 atlas-collector.py --confirm-authorized --mode ssh --seeds 192.168.10.1 \\
      --user admin --vendor cisco --out discovered-network.atlas-collector.json
"""
import argparse, json, re, shutil, subprocess, sys
from datetime import datetime, timezone

SCHEMA = "network-atlas-collector-v1"

OID_SYS_NAME  = "1.3.6.1.2.1.1.5.0"
OID_SYS_DESCR = "1.3.6.1.2.1.1.1.0"
OID_IF_DESCR  = "1.3.6.1.2.1.2.2.1.2"
OID_IP_ADDR   = "1.3.6.1.2.1.4.20.1.1"
OID_IP_MASK   = "1.3.6.1.2.1.4.20.1.3"
OID_LLDP_REM_SYS  = "1.0.8802.1.1.2.1.4.1.1.9"
OID_LLDP_REM_PORT = "1.0.8802.1.1.2.1.4.1.1.7"
OID_LLDP_LOC_PORT = "1.0.8802.1.1.2.1.3.7.1.3"
OID_CDP_DEV_ID    = "1.3.6.1.4.1.9.9.23.1.2.1.1.6"
OID_CDP_DEV_PORT  = "1.3.6.1.4.1.9.9.23.1.2.1.1.7"
OID_CDP_PLATFORM  = "1.3.6.1.4.1.9.9.23.1.2.1.1.8"

SSH_READ_ONLY_CMDS = {
    "cisco":   "terminal length 0\\nshow version\\nshow lldp neighbors detail\\nshow cdp neighbors detail\\nshow ip interface brief\\nshow vlan brief\\n",
    "arista":  "terminal length 0\\nshow version\\nshow lldp neighbors detail\\nshow ip interface brief\\nshow vlan\\n",
    "juniper": "show version | no-more\\nshow lldp neighbors | no-more\\nshow interfaces terse | no-more\\n",
    "aruba":   "no page\\nshow version\\nshow lldp neighbor-info detail\\nshow ip interface brief\\nshow vlan\\n",
}

def snmp_walk(host: str, community: str, oid: str, timeout: int = 3) -> list[tuple[str, str]]:
    cmd = ["snmpwalk", "-v2c", "-c", community, "-t", str(timeout), "-r", "1", "-Onq", host, oid]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        return []
    rows = []
    for line in res.stdout.splitlines():
        parts = line.strip().split(None, 1)
        if len(parts) == 2:
            rows.append((parts[0], parts[1].strip().strip('"')))
    return rows

def infer_vendor(descr: str) -> str:
    d = descr.lower()
    if "arista" in d or "eos" in d: return "arista"
    if "juniper" in d or "junos" in d: return "juniper"
    if "aruba" in d or "aos-cx" in d or "hewlett" in d: return "aruba"
    if "forti" in d: return "fortinet"
    if "palo alto" in d or "pan-os" in d: return "paloalto"
    if "ubiquiti" in d or "unifi" in d: return "ubiquiti"
    return "cisco"

def infer_role(name: str, descr: str) -> str:
    t = f"{name} {descr}".lower()
    if any(k in t for k in ("fw", "firewall", "srx", "fortigate", "pa-", "asa", "ftd")): return "firewall"
    if any(k in t for k in ("ap-", "wifi", "wlan", "cw9166", "access point")): return "ap"
    if any(k in t for k in ("c8300", "isr", "asr", "mx204", "router", "edge", "wan", "isp")): return "router"
    return "switch"

def collect_snmp(seeds: list[str], community: str) -> dict:
    if not shutil.which("snmpwalk"):
        sys.exit("Error: 'snmpwalk' (net-snmp) not found on PATH. Install net-snmp or use --mode ssh.")
    devices = []
    for host in seeds:
        names = snmp_walk(host, community, OID_SYS_NAME)
        descrs = snmp_walk(host, community, OID_SYS_DESCR)
        if not names and not descrs:
            print(f"[warn] no SNMP response from {host}", file=sys.stderr)
            continue
        sys_name = (names[0][1] if names else host).split(".")[0]
        sys_descr = descrs[0][1] if descrs else ""
        if_map = {oid.split(".")[-1]: val for oid, val in snmp_walk(host, community, OID_IF_DESCR)}
        loc_ports = {oid.split(".")[-1]: val for oid, val in snmp_walk(host, community, OID_LLDP_LOC_PORT)}
        ips = {oid.rsplit(".", 4)[-4:]: val for oid, val in snmp_walk(host, community, OID_IP_ADDR)}
        masks = {oid.rsplit(".", 4)[-4:]: val for oid, val in snmp_walk(host, community, OID_IP_MASK)}
        ifaces = []
        for idx, name in list(if_map.items())[:48]:
            ifaces.append({"name": name, "status": "up"})
        for k, ip in ips.items():
            if ip.startswith("127."): continue
            ifaces.append({"name": f"IP-{ip}", "ip": ip, "mask": masks.get(k, "255.255.255.0"), "status": "up"})
        lldp_sys = snmp_walk(host, community, OID_LLDP_REM_SYS)
        lldp_prt = {oid.rsplit(".", 3)[-3:]: val for oid, val in snmp_walk(host, community, OID_LLDP_REM_PORT)}
        neighbors = []
        for oid, rem_sys in lldp_sys:
            tail = oid.rsplit(".", 3)[-3:]
            loc_idx = tail[1] if len(tail) >= 2 else ""
            neighbors.append({
                "localPort": loc_ports.get(loc_idx, if_map.get(loc_idx, f"Port{loc_idx}")),
                "remoteDevice": rem_sys.split(".")[0],
                "remotePort": lldp_prt.get(tail, "Eth1"),
                "protocol": "lldp",
            })
        cdp_dev = snmp_walk(host, community, OID_CDP_DEV_ID)
        cdp_prt = {oid.rsplit(".", 2)[-2:]: val for oid, val in snmp_walk(host, community, OID_CDP_DEV_PORT)}
        cdp_plt = {oid.rsplit(".", 2)[-2:]: val for oid, val in snmp_walk(host, community, OID_CDP_PLATFORM)}
        for oid, rem_dev in cdp_dev:
            tail = oid.rsplit(".", 2)[-2:]
            loc_idx = tail[0] if tail else ""
            neighbors.append({
                "localPort": if_map.get(loc_idx, f"Port{loc_idx}"),
                "remoteDevice": rem_dev.split(".")[0],
                "remotePort": cdp_prt.get(tail, "Eth1"),
                "remotePlatform": cdp_plt.get(tail, ""),
                "protocol": "cdp",
            })
        devices.append({
            "name": sys_name,
            "mgmtIp": host,
            "vendor": infer_vendor(sys_descr),
            "model": sys_descr[:80],
            "role": infer_role(sys_name, sys_descr),
            "interfaces": ifaces,
            "neighbors": neighbors,
        })
        print(f"[ok] {sys_name} ({host}): {len(neighbors)} neighbor(s)")
    return {"schema": SCHEMA, "collectedAt": datetime.now(timezone.utc).isoformat(), "source": "snmpv2c", "devices": devices}

def collect_ssh(seeds: list[str], user: str, vendor: str) -> dict:
    if not shutil.which("ssh"):
        sys.exit("Error: 'ssh' client not found on PATH.")
    script = SSH_READ_ONLY_CMDS.get(vendor, SSH_READ_ONLY_CMDS["cisco"])
    chunks = []
    for host in seeds:
        print(f"[ssh] read-only show commands on {user}@{host} ({vendor})...", file=sys.stderr)
        res = subprocess.run(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", f"{user}@{host}"], input=script, capture_output=True, text=True)
        chunks.append(f"# --- DEVICE: {host} ({vendor}) ---\\n{res.stdout}")
    return {"schema": SCHEMA, "collectedAt": datetime.now(timezone.utc).isoformat(), "source": "ssh-readonly", "rawCli": "\\n".join(chunks), "devices": []}

def main() -> None:
    p = argparse.ArgumentParser(description="Network Atlas Read-Only Collector (v1)")
    p.add_argument("--confirm-authorized", action="store_true", help="Required: confirm you have explicit authorization to inspect the target network")
    p.add_argument("--mode", choices=["snmp", "ssh"], default="snmp")
    p.add_argument("--seeds", required=True, help="Comma-separated seed IPs/hostnames inside your authorized network")
    p.add_argument("--community", default="public", help="SNMPv2c read-only community string (for --mode snmp)")
    p.add_argument("--user", default="admin", help="SSH username (for --mode ssh)")
    p.add_argument("--vendor", choices=["cisco", "arista", "juniper", "aruba"], default="cisco")
    p.add_argument("--out", default="discovered-network.atlas-collector.json", help="Output JSON snapshot path")
    args = p.parse_args()
    if not args.confirm_authorized:
        sys.exit("Refused: pass --confirm-authorized to confirm you own or have permission to inspect these devices.")
    seeds = [s.strip() for s in args.seeds.split(",") if s.strip()]
    snap = collect_snmp(seeds, args.community) if args.mode == "snmp" else collect_ssh(seeds, args.user, args.vendor)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(snap, f, indent=2)
    print(f"Wrote {args.out} — import it in Network Atlas via File -> Import live network...")

if __name__ == "__main__":
    main()
`;
