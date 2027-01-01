/** v84: Standalone strictly READ-ONLY Python 3 Atlas Collector script (Auvik-style Phase 1).
 *  Runs on a laptop, jumpbox, or VM INSIDE a network you own/authorize—never inside the browser.
 *  Discovers devices & L2/L3 links via SNMPv2c (snmpwalk) and/or read-only SSH `show` commands,
 *  and exports a `network-atlas-collector-v1` JSON snapshot you drop into Network Atlas: File ▸ Discover & map live network (Live Ops)… */

export const COLLECTOR_FILENAME='atlas-collector.py';

export const ATLAS_COLLECTOR_SCRIPT=`#!/usr/bin/env python3
"""Network Atlas — Read-Only Live Network Collector (v1)

Discovers devices, interfaces, VLANs, and LLDP/CDP links on a network YOU own or have
explicit written authorization to inspect, and writes a JSON snapshot for:
  Network Atlas -> File -> Discover & map live network (Live Ops)... -> Collector JSON

STRICTLY READ-ONLY:
  - Uses ONLY SNMP GET/WALK (sysName, sysDescr, ifDescr, LLDP-MIB, CISCO-CDP-MIB, IP-MIB)
    and/or read-only SSH 'show' commands. Never sends 'enable'; never enters config mode;
    never modifies any device. For full config collection over SSH, use a read-only account
    already authorized to run 'show running-config' without typing 'enable'.
  - Automatically scrubs passwords, secrets, keys, PSKs, SNMP communities & URL credentials
    before writing the snapshot JSON.
  - Requires --confirm-authorized on every run. Never run against unauthorized or Meta
    production networks without formal approval.
  - Security tip: prefer --community-env ATLAS_SNMP_COMMUNITY over --community so the SNMP
    community string does not appear in process listings (ps aux) on shared jumpboxes.

Examples:
  # 1) SNMPv2c discovery (requires net-snmp 'snmpwalk' on PATH):
  ATLAS_SNMP_COMMUNITY=readonly python3 atlas-collector.py --confirm-authorized --mode snmp \\
      --seeds 192.168.10.1,192.168.10.2 --community-env ATLAS_SNMP_COMMUNITY \\
      --out discovered-network.atlas-collector.json

  # 2) Read-only SSH discovery (uses system 'ssh' client; runs only 'show' commands):
  python3 atlas-collector.py --confirm-authorized --mode ssh --seeds 192.168.10.1,192.168.10.2 \\
      --user admin --vendor cisco --out discovered-network.atlas-collector.json
"""
import argparse, json, os, re, shutil, subprocess, sys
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
    "cisco":   "terminal length 0\\nshow version\\nshow running-config\\nshow lldp neighbors detail\\nshow cdp neighbors detail\\nshow ip interface brief\\nshow vlan brief\\n",
    "arista":  "terminal length 0\\nshow version\\nshow running-config\\nshow lldp neighbors detail\\nshow ip interface brief\\nshow vlan\\n",
    "juniper": "show version | no-more\\nshow configuration | display set | no-more\\nshow lldp neighbors | no-more\\nshow interfaces terse | no-more\\n",
    "aruba":   "no page\\nshow version\\nshow running-config\\nshow lldp neighbor-info\\nshow ip interface brief\\nshow vlan\\n",
}

# Fail-closed secret detector: catches any line carrying a password, secret, key, PSK,
# SNMP community/user, auth credential, priv key, or URL user:pass — with a tiny explicit safe list.
SECRET_SAFE_RE = re.compile(
    r"^\\s*(?:crypto\\s+key\\s+generate\\s+rsa\\b|(?:no\\s+)?service\\s+password-encryption\\b|"
    r"ip\\s+ssh\\b|login\\s+local\\b|transport\\s+input\\b|private-vlan\\b|switchport\\s+private-vlan\\b|"
    r"set\\s+system\\s+services\\s+ssh\\b)",
    re.IGNORECASE,
)
SECRET_LINE_RE = re.compile(
    r"(?:://[^/\\s:@]+:[^/\\s@]+@|"
    r"(?:^|\\s)(?:snmp-server\\s+(?:community|host|user)\\b|snmpv3\\s+user\\b|set\\s+snmp\\s+(?:community|v3)\\b)|"
    r"\\b(?:password|passwd|secret|chap-secret|key-string|pre-shared-key|shared-secret|passphrase|"
    r"psk|community|authentication-key|message-digest-key|simple-password|encrypted-password|"
    r"plain-text-password|ascii-text|auth|priv)\\b\\s+\\S+|"
    r"(?:^|\\s)key\\s+(?:0|5|6|7|8|9|md5|sha|ascii|hex)?\\s*\\S+|"
    r"\\b(?:standby|vrrp|glbp)\\b.*\\bauthentication\\b)",
    re.IGNORECASE,
)

def strip_secrets(text: str) -> str:
    out = []
    for ln in text.splitlines():
        if SECRET_LINE_RE.search(ln) and not SECRET_SAFE_RE.search(ln):
            continue
        out.append(ln)
    return "\\n".join(out)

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

def short_host(raw: str) -> str:
    s = raw.strip()
    parts = s.split(".")
    if len(parts) == 4 and all(p.isdigit() for p in parts):
        return s
    return parts[0] if parts else s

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
        sys_name = short_host(names[0][1] if names else host)
        sys_descr = descrs[0][1] if descrs else ""
        if_map = {oid.split(".")[-1]: val for oid, val in snmp_walk(host, community, OID_IF_DESCR)}
        loc_ports = {oid.split(".")[-1]: val for oid, val in snmp_walk(host, community, OID_LLDP_LOC_PORT)}
        ips = {tuple(oid.rsplit(".", 4)[-4:]): val for oid, val in snmp_walk(host, community, OID_IP_ADDR)}
        masks = {tuple(oid.rsplit(".", 4)[-4:]): val for oid, val in snmp_walk(host, community, OID_IP_MASK)}
        ifaces = []
        for idx, name in list(if_map.items())[:48]:
            ifaces.append({"name": name, "status": "up"})
        for k, ip in ips.items():
            if ip.startswith("127."): continue
            ifaces.append({"name": f"IP-{ip}", "ip": ip, "mask": masks.get(k, "255.255.255.0"), "status": "up"})
        lldp_sys = snmp_walk(host, community, OID_LLDP_REM_SYS)
        lldp_prt = {tuple(oid.rsplit(".", 3)[-3:]): val for oid, val in snmp_walk(host, community, OID_LLDP_REM_PORT)}
        neighbors = []
        for oid, rem_sys in lldp_sys:
            tail = tuple(oid.rsplit(".", 3)[-3:])
            loc_idx = tail[1] if len(tail) >= 2 else ""
            neighbors.append({
                "localPort": loc_ports.get(loc_idx, if_map.get(loc_idx, f"Port{loc_idx}")),
                "remoteDevice": short_host(rem_sys),
                "remotePort": lldp_prt.get(tail, "Eth1"),
                "protocol": "lldp",
            })
        cdp_dev = snmp_walk(host, community, OID_CDP_DEV_ID)
        cdp_prt = {tuple(oid.rsplit(".", 2)[-2:]): val for oid, val in snmp_walk(host, community, OID_CDP_DEV_PORT)}
        cdp_plt = {tuple(oid.rsplit(".", 2)[-2:]): val for oid, val in snmp_walk(host, community, OID_CDP_PLATFORM)}
        for oid, rem_dev in cdp_dev:
            tail = tuple(oid.rsplit(".", 2)[-2:])
            loc_idx = tail[0] if tail else ""
            neighbors.append({
                "localPort": if_map.get(loc_idx, f"Port{loc_idx}"),
                "remoteDevice": short_host(rem_dev),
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
    if not devices:
        sys.exit("Error: no seed devices responded to SNMP. Check reachability and community string.")
    return {"schema": SCHEMA, "collectedAt": datetime.now(timezone.utc).isoformat(), "source": "snmpv2c", "devices": devices}

def collect_ssh(seeds: list[str], user: str, vendor: str) -> dict:
    if not shutil.which("ssh"):
        sys.exit("Error: 'ssh' client not found on PATH.")
    script = SSH_READ_ONLY_CMDS.get(vendor, SSH_READ_ONLY_CMDS["cisco"])
    chunks = []
    for host in seeds:
        print(f"[ssh] read-only show commands on {user}@{host} ({vendor})...", file=sys.stderr)
        res = subprocess.run(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", f"{user}@{host}"], input=script, capture_output=True, text=True)
        if res.returncode != 0 or not res.stdout.strip():
            err = (res.stderr or "empty output").strip().splitlines()[0] if (res.stderr or "").strip() else "no output"
            print(f"[error] SSH failed on {host} (rc={res.returncode}): {err}", file=sys.stderr)
            continue
        chunks.append(f"# --- DEVICE: {host} ({vendor}) ---\\n{strip_secrets(res.stdout)}")
    if not chunks:
        sys.exit("Error: SSH collection failed on all seed hosts. No snapshot written.")
    return {"schema": SCHEMA, "collectedAt": datetime.now(timezone.utc).isoformat(), "source": "ssh-readonly", "rawCli": "\\n".join(chunks), "devices": []}

def main() -> None:
    p = argparse.ArgumentParser(description="Network Atlas Read-Only Collector (v1)")
    p.add_argument("--confirm-authorized", action="store_true", help="Required: confirm you have explicit authorization to inspect the target network")
    p.add_argument("--mode", choices=["snmp", "ssh"], default="snmp")
    p.add_argument("--seeds", required=True, help="Comma-separated seed IPs/hostnames inside your authorized network")
    p.add_argument("--community", default="", help="SNMPv2c read-only community string (note: visible in process list; prefer --community-env)")
    p.add_argument("--community-env", default="", help="Environment variable holding the SNMPv2c community string (recommended)")
    p.add_argument("--user", default="admin", help="SSH username (for --mode ssh)")
    p.add_argument("--vendor", choices=["cisco", "arista", "juniper", "aruba"], default="cisco")
    p.add_argument("--out", default="discovered-network.atlas-collector.json", help="Output JSON snapshot path")
    args = p.parse_args()
    if not args.confirm_authorized:
        sys.exit("Refused: pass --confirm-authorized to confirm you own or have permission to inspect these devices.")
    seeds = [s.strip() for s in args.seeds.split(",") if s.strip()]
    if args.mode == "snmp":
        comm = os.environ.get(args.community_env, "") if args.community_env else (args.community or "public")
        if not comm:
            sys.exit(f"Error: environment variable {args.community_env} is empty or unset.")
        snap = collect_snmp(seeds, comm)
    else:
        snap = collect_ssh(seeds, args.user, args.vendor)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(snap, f, indent=2)
    print(f"Wrote {args.out} — import it in Network Atlas via File -> Discover & map live network (Live Ops)...")

if __name__ == "__main__":
    main()
`;
