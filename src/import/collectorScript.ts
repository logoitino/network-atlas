/** The scanner people download from Live Ops (v84 collector, v86 range scan). It runs on a computer INSIDE the network, never in the
 *  browser: a web page cannot scan a network. String.raw: what you read here is exactly the file people get (no backtick and no
 *  dollar-brace may appear in it). Identification happens in the app (scanFacts.ts): the script only reports what it saw. */

export const COLLECTOR_FILENAME='atlas-collector.py';

export const ATLAS_COLLECTOR_SCRIPT=String.raw`#!/usr/bin/env python3
"""Network Atlas: read-only network scanner and collector (v2)

Finds the devices on a network that is YOURS, or that its owner has allowed you to scan, and writes
one file to open in Network Atlas: File > Discover & map live network (Live Ops)... > Scan a Network.

The easy way. It shows the network this computer is on and asks before it scans:
  python3 atlas-collector.py            (Windows: py atlas-collector.py)

STRICTLY READ-ONLY
  - Scan: one ping per address, a connect-and-close on a few well-known ports of the devices that are there,
    what devices announce about themselves (mDNS, UPnP), and the names your network's own DNS has for them.
    It never logs in and never sends a password.
  - SNMP / SSH: only SNMP reads and "show" commands. It never sends "enable" and never enters config mode.
  - Passwords, keys, communities and URL logins are removed before anything is written.
  - Hardware addresses are not written: only the maker's half, and a code made with a key that stays on this computer.
    Anything that looks like one, or is labelled as a serial number, is taken out of device names too.
  - It refuses public addresses, ranges over 1,024 addresses, networks this computer is not on, and running over a VPN.
Work networks need the owner's approval first: a scan can set off their security alerts.

More:
  # A range you choose
  python3 atlas-collector.py --confirm-authorized --range 192.168.1.0/24
  # The same, and ask the switches and routers that allow SNMP for their model, ports and neighbors, following their neighbors inside the range
  ATLAS_SNMP_COMMUNITY=readonly python3 atlas-collector.py --confirm-authorized --range 192.168.1.0/24 --community-env ATLAS_SNMP_COMMUNITY
  # Only these devices, over SNMP (needs net-snmp's snmpwalk) or SSH
  ATLAS_SNMP_COMMUNITY=readonly python3 atlas-collector.py --confirm-authorized --mode snmp --seeds 192.168.10.1,192.168.10.2 --community-env ATLAS_SNMP_COMMUNITY
  python3 atlas-collector.py --confirm-authorized --mode ssh --seeds 192.168.10.1,192.168.10.2 --user admin --vendor cisco
"""
import argparse, hashlib, html, http.client, ipaddress, json, os, re, secrets, shutil, socket, struct, subprocess, sys, tempfile, threading, time, unicodedata
import urllib.parse, urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

SCHEMA = "network-atlas-collector-v1"

OID_SYS_NAME  = "1.3.6.1.2.1.1.5.0"
OID_SYS_DESCR = "1.3.6.1.2.1.1.1.0"
OID_SYS_SERVICES = "1.3.6.1.2.1.1.7.0"
OID_IF_DESCR  = "1.3.6.1.2.1.2.2.1.2"
OID_IP_ADDR   = "1.3.6.1.2.1.4.20.1.1"
OID_IP_MASK   = "1.3.6.1.2.1.4.20.1.3"
OID_LLDP_REM_SYS  = "1.0.8802.1.1.2.1.4.1.1.9"
OID_LLDP_REM_PORT = "1.0.8802.1.1.2.1.4.1.1.7"
OID_LLDP_LOC_PORT = "1.0.8802.1.1.2.1.3.7.1.3"
OID_CDP_DEV_ID    = "1.3.6.1.4.1.9.9.23.1.2.1.1.6"
OID_CDP_DEV_PORT  = "1.3.6.1.4.1.9.9.23.1.2.1.1.7"
OID_CDP_PLATFORM  = "1.3.6.1.4.1.9.9.23.1.2.1.1.8"
OID_CDP_ADDRESS   = "1.3.6.1.4.1.9.9.23.1.2.1.1.4"
OID_LLDP_REM_ADDR = "1.0.8802.1.1.2.1.4.2.1.3"

SSH_READ_ONLY_CMDS = {
    "cisco":   "terminal length 0\nshow version\nshow running-config\nshow lldp neighbors detail\nshow cdp neighbors detail\nshow ip interface brief\nshow vlan brief\n",
    "arista":  "terminal length 0\nshow version\nshow running-config\nshow lldp neighbors detail\nshow ip interface brief\nshow vlan\n",
    "juniper": "show version | no-more\nshow configuration | display set | no-more\nshow lldp neighbors | no-more\nshow interfaces terse | no-more\n",
    "aruba":   "no page\nshow version\nshow running-config\nshow lldp neighbor-info\nshow ip interface brief\nshow vlan\n",
}

# Fail-closed secret detector: catches any line carrying a password, secret, key, PSK,
# SNMP community/user, auth credential, priv key, or URL user:pass — with a tiny explicit safe list.
SECRET_SAFE_RE = re.compile(
    r"^\s*(?:crypto\s+key\s+generate\s+rsa\b|(?:no\s+)?service\s+password-encryption\b|"
    r"ip\s+ssh\b|login\s+local\b|transport\s+input\b|private-vlan\b|switchport\s+private-vlan\b|"
    r"set\s+system\s+services\s+ssh\b)",
    re.IGNORECASE,
)
SECRET_LINE_RE = re.compile(
    r"(?:://[^/\s:@]+:[^/\s@]+@|"
    r"(?:^|\s)(?:snmp-server\s+(?:community|host|user)\b|snmpv3\s+user\b|set\s+snmp\s+(?:community|v3)\b)|"
    r"\b(?:password|passwd|secret|chap-secret|key-string|pre-shared-key|shared-secret|passphrase|"
    r"psk|community|authentication-key|message-digest-key|simple-password|encrypted-password|"
    r"plain-text-password|ascii-text|auth|priv)\b\s+\S+|"
    r"(?:^|\s)key\s+(?:0|5|6|7|8|9|md5|sha|ascii|hex)?\s*\S+|"
    r"\b(?:standby|vrrp|glbp)\b.*\bauthentication\b)",
    re.IGNORECASE,
)

def strip_secrets(text: str) -> str:
    out = []
    for ln in text.splitlines():
        if SECRET_LINE_RE.search(ln) and not SECRET_SAFE_RE.search(ln):
            continue
        out.append(ln)
    return "\n".join(out)

_snmp_conf = {}
_snmp_lock = threading.Lock()

def in_range(ip, net):
    try:
        return ipaddress.ip_address(ip) in net
    except ValueError:
        return False

def snmp_env(community):
    """snmpwalk reads the community from a private file, so it never shows in the list of running programs"""
    with _snmp_lock:
        if community not in _snmp_conf:
            d = tempfile.TemporaryDirectory(prefix="atlas-snmp-")
            with os.fdopen(os.open(os.path.join(d.name, "snmp.conf"), os.O_WRONLY | os.O_CREAT, 0o600), "w") as f:
                f.write("defCommunity " + community + "\n")
            _snmp_conf[community] = d
    return {**os.environ, "SNMPCONFPATH": _snmp_conf[community].name}

def snmp_walk(host: str, community: str, oid: str, timeout: int = 3) -> list[tuple[str, str]]:
    cmd = ["snmpwalk", "-v2c", "-t", str(timeout), "-r", "1", "-Onq", host, oid]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, errors="replace", timeout=90, env=snmp_env(community))
    except subprocess.TimeoutExpired:
        return []
    if res.returncode != 0:
        return []
    rows = []
    for line in res.stdout.splitlines():
        parts = line.strip().split(None, 1)
        if len(parts) == 2:
            rows.append((parts[0], parts[1].strip().strip('"')))
    return rows

NETWORK_MAKER_RE = re.compile(r"cisco|\bios\b|nx-os|arista|\beos\b|juniper|junos|aruba|aos-cx|procurve|hewlett|forti|palo alto|pan-os|ubiquiti|unifi|edgeos|edgeswitch|mikrotik|routeros|netgear|tp-link|meraki|extreme|brocade|ruckus|dell.{0,20}(?:switch|networking)", re.I)

# what a device calls itself has to say it is network gear. A maker's name is not enough: Cisco makes phones, HP makes printers
NETWORK_GEAR_RE = re.compile(r"switch|router|firewall|gateway|access point|wireless (?:lan )?controller|catalyst|nexus|\bios\b|ios[- ]x[er]|nx-os|\beos\b|junos|aos-cx|arubaos|procurve|fortigate|fortios|pan-os|edgeos|edgeswitch|unifi|ubnt|\busw|\buap|routeros|mikrotik|\baruba|extremexos|extreme networks|ironware|fastiron|ruckus|brocade|powerconnect|dell.{0,25}networking|comware|versatile routing|\bvrp\b|adaptive security|firepower|meraki|\bdgs-|\bdes-|zyxel|sonicwall|watchguard|fireware|pfsense|opnsense|openwrt|\budm|\bsonic\b|cumulus|vyos|\bJ9\d{3}A", re.I)
NOT_GEAR_RE = re.compile(r"phone|print|laserjet|jetdirect|officejet|camera|\bups\b|multi-environment|\bwindows\b|diskstation|synology|\bqnap\b|\besxi\b", re.I)

def is_gear(descr, services):
    """is this a switch, router, firewall or access point? By what it calls itself, or by the jobs it says it does
    (sysServices: 2 passes traffic on a network, 4 between networks)"""
    return not NOT_GEAR_RE.search(descr) and bool(NETWORK_GEAR_RE.search(descr) or services & 6)

def infer_vendor(descr: str) -> str:
    d = descr.lower()
    if not NETWORK_MAKER_RE.search(descr): return "generic"
    if "arista" in d or re.search(r"\beos\b", d): return "arista"
    if "juniper" in d or "junos" in d: return "juniper"
    if "aruba" in d or "aos-cx" in d or "hewlett" in d: return "aruba"
    if "forti" in d: return "fortinet"
    if "palo alto" in d or "pan-os" in d: return "paloalto"
    if "ubiquiti" in d or "unifi" in d: return "ubiquiti"
    return "cisco" if re.search(r"cisco|\bios\b|nx-os|meraki", d) else "generic"

def infer_role(name: str, descr: str) -> str:
    t = f"{name} {descr}".lower()
    if any(k in t for k in ("fw", "firewall", "srx", "fortigate", "pa-", "asa", "ftd", "adaptive security", "firepower", "meraki mx", "pfsense", "opnsense", "sonicwall", "watchguard")): return "firewall"
    if any(k in t for k in ("ap-", "meraki mr", "wifi", "wlan", "cw9166", "access point")): return "ap"
    if any(k in t for k in ("c8300", "isr", "asr", "mx204", "udm", "dream machine", "router", "edge", "wan", "isp")): return "router"
    return "switch"

def short_host(raw: str) -> str:
    s = raw.strip()
    parts = s.split(".")
    if len(parts) == 4 and all(p.isdigit() for p in parts):
        return s
    return parts[0] if parts else s

def collect_snmp(seeds: list[str], community: str, inside=None, follow: bool = False) -> dict:
    """read each device. With follow, also the neighbors they name, as long as their address is inside the given range"""
    if not shutil.which("snmpwalk"):
        sys.exit("Error: 'snmpwalk' (net-snmp) not found on PATH. Install net-snmp or use --mode ssh.")
    devices = []
    if follow:   # most devices do not answer SNMP: ask all of them at once, then read the ones that do
        with ThreadPoolExecutor(WORKERS) as ex:
            seeds = [h for h, ok in zip(seeds, ex.map(lambda h: snmp_walk(h, community, OID_SYS_NAME, 2), seeds)) if ok]
    queue, asked = list(seeds), set()
    while queue and len(asked) < MAX_HOSTS:
        host = queue.pop(0)
        if host in asked:
            continue
        asked.add(host)
        names = snmp_walk(host, community, OID_SYS_NAME)
        descrs = snmp_walk(host, community, OID_SYS_DESCR)
        if not names and not descrs:
            print(f"[warn] no SNMP response from {host}", file=sys.stderr)
            continue
        sys_name = clean(short_host(names[0][1] if names else host)) or host
        sys_descr = clean(descrs[0][1], limit=300) if descrs else ""
        jobs = snmp_walk(host, community, OID_SYS_SERVICES) if follow else []
        services = int(jobs[0][1]) if jobs and jobs[0][1].isdigit() else 0
        if_map = {oid.split(".")[-1]: val for oid, val in snmp_walk(host, community, OID_IF_DESCR)}
        loc_ports = {oid.split(".")[-1]: val for oid, val in snmp_walk(host, community, OID_LLDP_LOC_PORT)}
        ips = {tuple(oid.rsplit(".", 4)[-4:]): val for oid, val in snmp_walk(host, community, OID_IP_ADDR)}
        masks = {tuple(oid.rsplit(".", 4)[-4:]): val for oid, val in snmp_walk(host, community, OID_IP_MASK)}
        ifaces = []
        for idx, name in list(if_map.items())[:48]:
            ifaces.append({"name": clean(name) or f"Port{idx}", "status": "up"})
        for k, ip in ips.items():
            if ip.startswith("127."): continue
            ifaces.append({"name": f"IP-{ip}", "ip": ip, "mask": masks.get(k, "255.255.255.0"), "status": "up"})
        lldp_sys = snmp_walk(host, community, OID_LLDP_REM_SYS)
        lldp_prt = {tuple(oid.rsplit(".", 3)[-3:]): val for oid, val in snmp_walk(host, community, OID_LLDP_REM_PORT)}
        neighbors, lldp_ip, cdp_ip = [], {}, {}
        for oid, _ in snmp_walk(host, community, OID_LLDP_REM_ADDR):   # the neighbor's address is part of the row's own number
            p = oid.split(".")
            if len(p) > 9 and p[-6:-4] == ["1", "4"]:
                lldp_ip[tuple(p[-9:-6])] = ".".join(p[-4:])
        for oid, val in snmp_walk(host, community, OID_CDP_ADDRESS):
            h = val.split()
            if len(h) == 4 and all(re.fullmatch(r"[0-9A-Fa-f]{2}", x) for x in h):
                cdp_ip[tuple(oid.split(".")[-2:])] = ".".join(str(int(x, 16)) for x in h)
        for oid, rem_sys in lldp_sys:
            tail = tuple(oid.rsplit(".", 3)[-3:])
            loc_idx = tail[1] if len(tail) >= 2 else ""
            neighbors.append({
                "localPort": clean(loc_ports.get(loc_idx, if_map.get(loc_idx, ""))) or f"Port{loc_idx}",
                "remoteDevice": clean(short_host(rem_sys)) or "unnamed",
                "remotePort": clean(lldp_prt.get(tail, "Eth1")) or "Port",
                **({"remoteIp": lldp_ip[tail]} if tail in lldp_ip else {}),
                "protocol": "lldp",
            })
        cdp_dev = snmp_walk(host, community, OID_CDP_DEV_ID)
        cdp_prt = {tuple(oid.rsplit(".", 2)[-2:]): val for oid, val in snmp_walk(host, community, OID_CDP_DEV_PORT)}
        cdp_plt = {tuple(oid.rsplit(".", 2)[-2:]): val for oid, val in snmp_walk(host, community, OID_CDP_PLATFORM)}
        for oid, rem_dev in cdp_dev:
            tail = tuple(oid.rsplit(".", 2)[-2:])
            loc_idx = tail[0] if tail else ""
            neighbors.append({
                "localPort": clean(if_map.get(loc_idx, "")) or f"Port{loc_idx}",
                "remoteDevice": clean(short_host(rem_dev)) or "unnamed",
                "remotePort": clean(cdp_prt.get(tail, "Eth1")) or "Port",
                "remotePlatform": clean(cdp_plt.get(tail, "")),
                **({"remoteIp": cdp_ip[tail]} if tail in cdp_ip else {}),
                "protocol": "cdp",
            })
        devices.append({
            "name": sys_name,
            "mgmtIp": host,
            "vendor": infer_vendor(sys_descr),
            "model": sys_descr[:80],
            "role": infer_role(sys_name, sys_descr),
            **({"gear": is_gear(sys_descr, services)} if follow else {}),
            "interfaces": ifaces,
            "neighbors": neighbors,
        })
        print(f"[ok] {sys_name} ({host}): {len(neighbors)} neighbor(s)")
        if follow:
            for n in neighbors:
                ip = n.get("remoteIp", "")
                if ip and inside is not None and in_range(ip, inside):
                    queue.append(ip)
    if not devices and not follow:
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
            print(f"[error] SSH failed on {host} (rc={res.returncode}): {clean(err)}", file=sys.stderr)
            continue
        chunks.append(f"# --- DEVICE: {host} ({vendor}) ---\n{strip_secrets(res.stdout)}")
    if not chunks:
        sys.exit("Error: SSH collection failed on all seed hosts. No snapshot written.")
    return {"schema": SCHEMA, "collectedAt": datetime.now(timezone.utc).isoformat(), "source": "ssh-readonly", "rawCli": "\n".join(chunks), "devices": []}

# ------------------------------------------------------------------------------------------
# Range scan: who is on this network? No logins, nothing written to any device. It sends one
# ping per address, checks a short list of well-known ports on the devices that are there, and
# listens to what devices announce about themselves (mDNS and UPnP).
# ------------------------------------------------------------------------------------------
MAX_HOSTS = 1024
WORKERS = 16
CONNECT_TIMEOUT = 0.6
PRIVATE = [ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")]
# 9100 (raw printing) is left out on purpose: some printers print whatever reaches it.
SCAN_PORTS = [22, 53, 80, 139, 443, 445, 515, 548, 554, 631, 1400, 3389, 5000, 5357, 7000, 8008, 8009, 8080, 8123, 8443, 32400, 62078]
TUNNEL_RE = re.compile(r"^(?:feth|utun|tun|tap|ppp|wg|ipsec|gpd|cscotun|nordlynx|tailscale|zt)", re.I)
# Windows lets a VPN call its adapter "Ethernet 2": what the adapter says it is counts, not what it is called
WIN_TUNNEL_RE = re.compile(r"vpn|virtual|tunnel|\btap\b|tap-|wintun|wireguard|anyconnect|globalprotect|pangp|forti|juniper|pulse|ivanti|zerotier|tailscale|zscaler|check ?point|sonicwall|nord|hyper-v|vmware|cloudflare|netskope|cisco", re.I)
VIRTUAL_RE = re.compile(r"^(?:lo|docker|br-|virbr|veth|vmnet|vboxnet|bridge1\d\d|awdl|llw|ap\d)|vEthernet|VirtualBox|VMware|Loopback", re.I)
MDNS_TYPES = ["_services._dns-sd._udp", "_airplay._tcp", "_raop._tcp", "_googlecast._tcp", "_ipp._tcp", "_ipps._tcp", "_printer._tcp",
              "_pdl-datastream._tcp", "_hap._tcp", "_smb._tcp", "_afpovertcp._tcp", "_ssh._tcp", "_sonos._tcp", "_spotify-connect._tcp",
              "_hue._tcp", "_workstation._tcp", "_companion-link._tcp", "_androidtvremote2._tcp", "_amzn-wplay._tcp", "_matter._tcp",
              "_home-assistant._tcp", "_device-info._tcp", "_rtsp._tcp", "_axis-video._tcp", "_rdlink._tcp"]
# The only details kept from what a device announces. Everything else (serial numbers, addresses, tokens) is dropped.
TXT_KEEP = {"md", "model", "ty", "am", "fn", "usb_mfg", "usb_mdl", "manufacturer"}


# a port's own name, as equipment writes it ("Gi1/0/1", "xe-0/0/3"), not a label a person typed
PORT_NAME_RE = re.compile(r"(?:[a-z]*gig[a-z]*|(?:fast)?ethernet|gi|te|fa|et|eth|en|hu|fo|tw|twe|[gxe][et]-|port|port-channel|po|nic|vlan|ip-|lan|wan|loopback|lo|mgmt) ?\d[\d/:.]{0,14}|\d[\d/:.]{0,14}", re.I)
KNOWN_MACS = set()   # the hardware addresses of this scan, so their second half can be taken out of names too


def clean(text, mac="", limit=60):
    """a device's own words, safe to print and to keep: no control characters, no hardware address (some printers, phones and
    speakers put theirs in their name or port), and not too long"""
    text = "".join(c if unicodedata.category(c)[0] != "C" else " " for c in str(text)[:400])
    # with a digit in it: "Facade Decade" is a name
    text = re.sub(r"(?:[0-9A-Fa-f]{2}[ :.-]?){5}[0-9A-Fa-f]{2}|\b(?:[0-9A-Fa-f]{1,2}:){5}[0-9A-Fa-f]{1,2}\b", lambda m: "" if re.search(r"\d", m.group()) else m.group(), text)
    text = re.sub(r"\b(?:s/?n|serial(?:\s*(?:no|number|#))?)\b[\s.:#=]*[A-Za-z0-9-]{4,}", "", text, flags=re.I)
    squeezed = re.sub(r"[ :.-]", "", text).upper()
    for m in KNOWN_MACS | ({mac} if mac else set()):
        h = m[6:]
        if h in squeezed:
            text = re.sub("[ :.-]?".join((h[:2], h[2:4], h[4:])), "", text, flags=re.I)
    return re.sub(r"\s+", " ", text).strip(" -_.,@()[]")[:limit]


def run(cmd, timeout=15):
    """a local command's text, or '' when it is missing or fails"""
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, errors="replace")
        return r.stdout if r.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def parse_ifconfig(text):
    """macOS / BSD: (interface, address, prefix length, is a tunnel)"""
    out, name, ptp = [], "", False
    for ln in text.splitlines():
        m = re.match(r"^(\S+?):\s+flags=\S*<([^>]*)>", ln)
        if m:
            name, ptp = m.group(1), "POINTOPOINT" in m.group(2)
            continue
        m = re.match(r"^\s+inet (\d+\.\d+\.\d+\.\d+)(?: --> \S+)? netmask (0x[0-9a-fA-F]+|\d+\.\d+\.\d+\.\d+)", ln)
        if m:
            mask = int(m.group(2), 16) if m.group(2).startswith("0x") else int(ipaddress.ip_address(m.group(2)))
            out.append((name, m.group(1), bin(mask).count("1"), ptp or bool(TUNNEL_RE.match(name))))
    return out


def parse_ip_addr(text):
    """Linux 'ip -o -4 addr show'"""
    out = []
    for ln in text.splitlines():
        m = re.match(r"^\d+:\s+(\S+)\s+inet (\d+\.\d+\.\d+\.\d+)(?: peer \S+?)?/(\d+)", ln)
        if m:
            out.append((m.group(1), m.group(2), int(m.group(3)), " peer " in ln or bool(TUNNEL_RE.match(m.group(1)))))
    return out


def parse_windows_addr(text):
    try:
        rows = json.loads(text or "[]")
    except ValueError:
        return []
    rows = rows if isinstance(rows, list) else [rows]
    # only a physical adapter whose description does not name a VPN is trusted to be this network
    return [(r["InterfaceAlias"], r["IPAddress"], int(r["PrefixLength"]), not r.get("Physical") or bool(WIN_TUNNEL_RE.search(f"{r.get('Description') or ''} {r['InterfaceAlias']}")))
            for r in rows if r.get("IPAddress")]


def own_networks():
    """this computer's own networks, loopback and virtual machine networks left out"""
    if sys.platform == "win32":
        rows = parse_windows_addr(run(["powershell", "-NoProfile", "-Command", "$a=@{}; Get-NetAdapter | ForEach-Object { $a[[string]$_.ifIndex]=$_ }; Get-NetIPAddress -AddressFamily IPv4 | ForEach-Object { $n=$a[[string]$_.InterfaceIndex]; [pscustomobject]@{InterfaceAlias=$_.InterfaceAlias;IPAddress=$_.IPAddress;PrefixLength=$_.PrefixLength;Physical=[bool]($n -and $n.HardwareInterface);Description=[string]$n.InterfaceDescription} } | ConvertTo-Json"]))
    elif sys.platform.startswith("linux"):
        rows = parse_ip_addr(run(["ip", "-o", "-4", "addr", "show"]))
    else:
        rows = parse_ifconfig(run(["/sbin/ifconfig"]))
    out = []
    for name, ip, plen, tunnel in rows:
        net = ipaddress.ip_network(f"{ip}/{plen}", strict=False)
        if net.is_loopback or net.is_link_local:
            continue
        if VIRTUAL_RE.search(name):
            if not name.startswith("vEthernet"):
                continue
            tunnel = True   # Hyper-V can put the real network behind one of these: set aside, but named in the message
        out.append({"name": name, "ip": ip, "net": net, "tunnel": tunnel or plen >= 31})
    return out


def default_route():
    """(router address, interface) this computer sends everything else to"""
    if sys.platform == "win32":
        try:
            r = json.loads(run(["powershell", "-NoProfile", "-Command", "Get-NetRoute -DestinationPrefix 0.0.0.0/0 | Sort-Object RouteMetric | Select-Object -First 1 NextHop,InterfaceAlias | ConvertTo-Json"]) or "{}")
            return r.get("NextHop", ""), r.get("InterfaceAlias", "")
        except ValueError:
            return "", ""
    # the way out is asked for by address: some VPNs leave the default route alone and add two half-internet routes over it
    if sys.platform.startswith("linux"):
        m = re.search(r"^default(?: via (\S+))? dev (\S+)", run(["ip", "-4", "route", "show", "default"]), re.M)
        out = re.search(r"\bdev (\S+)", run(["ip", "-4", "route", "get", "1.1.1.1"]))
        return (m.group(1) or "") if m else "", out.group(1) if out else m.group(2) if m else ""
    t, o = run(["/sbin/route", "-n", "get", "default"]), run(["/sbin/route", "-n", "get", "1.1.1.1"])
    gw, dev = re.search(r"gateway: (\d\S+)", t), re.search(r"interface: (\S+)", o) or re.search(r"interface: (\S+)", t)
    return (gw.group(1) if gw else ""), (dev.group(1) if dev else "")


def check_range(text, nets, allow_routed=False):
    """the range as a network, or a reason to refuse it"""
    try:
        net = ipaddress.ip_network(text.strip(), strict=False)
    except ValueError:
        return None, f"'{text}' is not a network range. Write it like 192.168.1.0/24."
    if net.version != 4:
        return None, "only IPv4 ranges can be scanned."
    if not any(net.subnet_of(p) for p in PRIVATE):
        return None, f"{net} is not a private network range. This scanner only looks at private networks (10.x, 172.16-31.x, 192.168.x)."
    if net.num_addresses > MAX_HOSTS:
        return None, f"{net} has {net.num_addresses} addresses. The limit is {MAX_HOSTS} (a /22). Scan a smaller part."
    if not allow_routed and not any(net.subnet_of(n["net"]) for n in nets if not n["tunnel"]):
        here = ", ".join(dict.fromkeys(str(n["net"]) for n in nets if not n["tunnel"])) or "no network"
        return None, f"this computer is not on {net} (it is on {here}). Use --allow-routed if you do have permission to scan a network beyond your own."
    return net, ""


def ping(ip):
    if sys.platform == "win32":
        cmd = ["ping", "-n", "1", "-w", "700", ip]
    elif sys.platform == "darwin":
        cmd = ["ping", "-n", "-c", "1", "-W", "700", ip]
    else:
        cmd = ["ping", "-n", "-c", "1", "-W", "1", ip]
    return "ttl=" in run(cmd, timeout=4).lower()


def parse_arp(text):
    """address -> hardware address, from 'arp -an', Windows 'arp -a' or 'ip neigh'"""
    out = {}
    for ln in text.splitlines():
        ip = re.search(r"(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])", ln)
        mac = re.search(r"(?<![0-9a-fA-F:-])((?:[0-9a-fA-F]{1,2}[:-]){5}[0-9a-fA-F]{1,2})(?![0-9a-fA-F:-])", ln)
        if not ip or not mac or re.search(r"FAILED|incomplete", ln):
            continue
        parts = [p.zfill(2).upper() for p in re.split(r"[:-]", mac.group(1))]
        if int(parts[0], 16) & 1 or parts == ["00"] * 6:   # broadcast and group addresses are not devices
            continue
        out[ip.group(1)] = "".join(parts)
    return out


def arp_table():
    if sys.platform.startswith("linux"):
        return parse_arp(run(["ip", "-4", "neigh", "show"]))
    return parse_arp(run(["arp", "-a"] if sys.platform == "win32" else ["/usr/sbin/arp", "-an"]))


def open_ports(ip):
    """which of the well-known ports accept a connection. It is closed at once: no data is sent"""
    found = []
    for port in SCAN_PORTS:
        try:
            with socket.create_connection((ip, port), timeout=CONNECT_TIMEOUT):
                found.append(port)
        except OSError:
            pass
    return found


def dns_query(names):
    q = struct.pack(">HHHHHH", 0, 0, len(names), 0, 0, 0)
    for n in names:
        for label in (n + ".local").split("."):
            q += bytes([len(label)]) + label.encode()
        q += b"\x00" + struct.pack(">HH", 12, 0x8001)   # PTR, answer straight back to me
    return q


def dns_name(data, pos):
    """a name in a DNS message, and where the message goes on. Bad or looping messages raise ValueError"""
    labels, end, jumps = [], None, 0
    while True:
        if pos >= len(data):
            raise ValueError("cut short")
        n = data[pos]
        if n & 0xC0 == 0xC0:
            if pos + 1 >= len(data) or jumps > 20:
                raise ValueError("bad pointer")
            end = pos + 2 if end is None else end
            pos, jumps = ((n & 0x3F) << 8) | data[pos + 1], jumps + 1
            continue
        if n == 0:
            return labels, (pos + 1 if end is None else end)
        if n > 63 or len(labels) > 60:
            raise ValueError("bad label")
        labels.append(data[pos + 1:pos + 1 + n].decode("utf-8", "replace"))
        pos += 1 + n


def parse_mdns(data):
    """what one mDNS answer says: services, instance names, host names -> addresses, kept details"""
    out = {"services": set(), "names": [], "hosts": {}, "txt": {}}
    try:
        _, _, qd, an, ns, ar = struct.unpack(">HHHHHH", data[:12])
        pos = 12
        for _ in range(qd):
            pos = dns_name(data, pos)[1] + 4
        for _ in range(min(an + ns + ar, 200)):
            name, pos = dns_name(data, pos)
            rtype, _, _, size = struct.unpack(">HHIH", data[pos:pos + 10])
            pos += 10
            body = data[pos:pos + size]
            svc = next((f"{name[i]}.{name[i + 1]}" for i in range(len(name) - 1) if name[i].startswith("_") and name[i + 1] in ("_tcp", "_udp")), "")
            if svc and name[0] != "_services":
                out["services"].add(svc)
            if rtype == 12:
                target = dns_name(data, pos)[0]
                if name[:1] == ["_services"]:
                    out["services"].add(".".join(target[:2]))
                elif target and not target[0].startswith("_"):
                    out["names"].append((svc, target[0]))
            elif rtype == 1 and size == 4:
                out["hosts"][name[0]] = socket.inet_ntoa(body)
            elif rtype == 16:
                i = 0
                while i < len(body):
                    kv = body[i + 1:i + 1 + body[i]].decode("utf-8", "replace")
                    i += 1 + body[i]
                    k, _, v = kv.partition("=")
                    if k.lower() in TXT_KEEP and v:
                        out["txt"][k.lower()] = v[:60]
            pos += size
    except (ValueError, struct.error, IndexError):
        pass
    return out


def listen_mdns(own_ip, net, seconds=4.0):
    """address -> what that device announces. An answer counts for the address it came from, unless it names another one
    (an Apple TV answers for computers that are asleep)"""
    found = {}
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 255)
        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(own_ip))
        s.bind((own_ip, 0))
        s.settimeout(0.3)
        start, sent = time.time(), 0
        while time.time() - start < seconds:
            if sent < 2 and time.time() - start >= sent * 1.2:
                for i in range(0, len(MDNS_TYPES), 9):
                    s.sendto(dns_query(MDNS_TYPES[i:i + 9]), ("224.0.0.251", 5353))
                sent += 1
            try:
                data, addr = s.recvfrom(9000)
            except socket.timeout:
                continue
            a = parse_mdns(data)
            owners = {x for x in a["hosts"].values() if ipaddress.ip_address(x) in net} or {addr[0]}
            ip = addr[0] if addr[0] in owners else min(owners)
            if ipaddress.ip_address(ip) not in net:
                continue
            f = found.setdefault(ip, {"services": set(), "names": [], "host": "", "txt": {}})
            if len(f["services"]) < 60:
                f["services"] |= a["services"]
            f["names"] = (f["names"] + [n for n in a["names"] if n not in f["names"]])[:60]
            f["host"] = f["host"] or next((h for h, x in a["hosts"].items() if x == ip), "")
            f["txt"].update(a["txt"])
        s.close()
    except OSError:
        pass
    return found


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def read_upnp(url, ip):
    """a device's own description page. Only from the address that offered it, never through a proxy or a redirect, 64 KB at most"""
    try:
        u = urllib.parse.urlsplit(url)
        if u.scheme != "http" or u.hostname != ip or u.username is not None:
            return {}
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect)
        with opener.open(url, timeout=2) as r:
            text = r.read(65536).decode("utf-8", "replace")
    except (OSError, ValueError, http.client.HTTPException):
        return {}
    got = {}
    for key, tag in (("name", "friendlyName"), ("maker", "manufacturer"), ("model", "modelName"), ("type", "deviceType")):
        m = re.search(rf"<{tag}>([^<]{{1,200}})</{tag}>", text)
        if m:
            got[key] = clean(html.unescape(m.group(1)))
    return {k: v for k, v in got.items() if v}


def read_all_upnp(urls, seconds=5.0):
    """every page at once, and nobody is waited for longer than this: a device may send one letter a second"""
    got = {}
    ts = [threading.Thread(target=lambda ip=ip, u=u: got.__setitem__(ip, read_upnp(u, ip)), daemon=True) for ip, u in list(urls.items())[:64]]
    for x in ts:
        x.start()
    end = time.time() + seconds
    for x in ts:
        x.join(max(0, end - time.time()))
    return {ip: d for ip, d in list(got.items()) if d}


def listen_upnp(own_ip, net, seconds=3.0):
    urls = {}
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(own_ip))
        s.bind((own_ip, 0))
        s.settimeout(0.3)
        ask = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: upnp:rootdevice\r\n\r\n"
        s.sendto(ask.encode(), ("239.255.255.250", 1900))
        end = time.time() + seconds
        while time.time() < end:
            try:
                data, addr = s.recvfrom(4096)
            except socket.timeout:
                continue
            m = re.search(rb"^location:\s*(\S+)", data, re.I | re.M)
            if m and ipaddress.ip_address(addr[0]) in net:
                urls.setdefault(addr[0], m.group(1).decode("ascii", "ignore"))
        s.close()
    except OSError:
        pass
    return read_all_upnp(urls)


def reverse_names(ips, seconds=4.0):
    """names from the network's own DNS. Slow answers are not waited for"""
    got = {}

    def one(ip):
        try:
            n = socket.gethostbyaddr(ip)[0]
            if n and n != ip:
                got[ip] = n.split(".")[0]
        except OSError:
            pass
    ts = [threading.Thread(target=one, args=(ip,), daemon=True) for ip in ips]
    for t in ts:
        t.start()
    end = time.time() + seconds
    for t in ts:
        t.join(max(0, end - time.time()))
    return dict(got)


def scan_key():
    """a random key that stays on this computer. It turns a hardware address into a code, so the next scan can tell it is the
    same device while the file never holds the address itself"""
    path = os.path.join(os.path.expanduser("~"), ".network-atlas-scan-key")
    try:
        with open(path, "rb") as f:
            k = f.read()
        if len(k) >= 16:
            return k
    except OSError:
        pass
    k = secrets.token_bytes(32)
    try:
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "wb") as f:
            f.write(k)
    except OSError:
        pass
    return k


def scan_range(net, own, gateway, community="", names=True):
    began = time.time()
    hosts = [str(h) for h in (net.hosts() if net.prefixlen < 31 else net)]
    say = lambda s: print(s, file=sys.stderr, flush=True)
    say(f"Scanning {net}: {len(hosts)} addresses, one ping each. This takes about a minute.")
    heard, upnp = {}, {}

    def listen(into, ask, *a):   # what devices announce is extra: no answer, however odd, may stop the scan
        try:
            into.update(ask(*a))
        except Exception:
            pass
    ears = [threading.Thread(target=listen, args=(into, ask, own["ip"], net), daemon=True) for into, ask in ((heard, listen_mdns), (upnp, listen_upnp))] if ipaddress.ip_address(own["ip"]) in net else []
    for t in ears:
        t.start()
    with ThreadPoolExecutor(WORKERS) as ex:
        up = {ip for ip, ok in zip(hosts, ex.map(ping, hosts)) if ok}
    macs = {ip: m for ip, m in arp_table().items() if ip in set(hosts)}
    shared = Counter(macs.values())
    KNOWN_MACS.update(macs.values())
    for t in ears:
        t.join(12)
    heard, upnp = dict(heard), dict(upnp)
    inside = set(hosts)
    here = {ip: {"ping"} for ip in up}
    for ip, m in macs.items():
        if shared[m] <= 3:   # one device answering for the whole range (a router's proxy ARP) is not 254 devices
            here.setdefault(ip, set()).add("arp")
    for src, tag in ((heard, "mdns"), (upnp, "upnp")):
        for ip in src:
            if ip in inside:
                here.setdefault(ip, set()).add(tag)
    if own["ip"] in inside:
        here.setdefault(own["ip"], set()).add("self")
    ips = sorted(here, key=lambda x: int(ipaddress.ip_address(x)))
    say(f"Found {len(ips)} devices. Looking at what each one offers...")
    with ThreadPoolExecutor(WORKERS) as ex:
        ports = dict(zip(ips, ex.map(open_ports, ips)))
    dns = reverse_names(ips) if names else {}
    key = scan_key()
    devices = []
    for ip in ips:
        m, h, u, mac = heard.get(ip, {}), heard.get(ip, {}).get("names", []), upnp.get(ip, {}), macs.get(ip, "")
        private = bool(mac) and bool(int(mac[:2], 16) & 2)
        seen = {"how": sorted(here[ip]), "ports": ports[ip], "services": sorted(m.get("services", []))[:40]}
        if mac:
            seen["id"] = hashlib.sha256(key + mac.encode()).hexdigest()[:12]
            if private:
                seen["privateAddress"] = True
            else:
                seen["oui"] = mac[:6]
        if ip == own["ip"]:
            seen["self"] = True
        if ip == gateway:
            seen["gateway"] = True
        if m.get("txt"):
            seen["says"] = {k: v for k, v in ((k, clean(v, mac)) for k, v in m["txt"].items()) if v}
        if u:
            seen["upnp"] = {k: v for k, v in ((k, clean(v, mac)) for k, v in u.items() if names or k != "name") if v}
        name = ""
        if names:
            inst = [n.split("@", 1)[-1] for svc, n in h if svc in ("_airplay._tcp", "_googlecast._tcp", "_raop._tcp", "_companion-link._tcp", "_smb._tcp", "_hap._tcp", "_ipp._tcp", "_printer._tcp")]
            own_name = socket.gethostname().split(".")[0] if ip == own["ip"] else ""
            name = next((c for c in (clean(x, mac) for x in [m.get("txt", {}).get("fn", "")] + inst + [m.get("host", ""), u.get("name", ""), dns.get(ip, ""), own_name]) if c), "")
        else:
            seen.get("says", {}).pop("fn", None)
        devices.append({"name": name or ip, "mgmtIp": ip, "seen": seen})
    if community:
        say("Reading the devices that allow SNMP, and their neighbors...")
        full = collect_snmp([d["mgmtIp"] for d in devices], community, net, True)
        by_ip = {d["mgmtIp"]: d for d in devices}
        for f in full["devices"]:
            old = by_ip.get(f["mgmtIp"])
            if not names:   # "Linux my-server 6.1 ...": a description can hold the name
                f["model"] = re.sub(r"^(Linux|Darwin|FreeBSD|SunOS|Windows) \S+", r"\1", f["model"])
                if len(f["name"]) > 2 and f["name"] != f["mgmtIp"]:
                    f["model"] = re.sub(re.escape(f["name"]), "", f["model"], flags=re.I).strip()
            if not f.pop("gear", is_gear(f["model"], 0)):   # a printer that allows SNMP is still a printer
                if not old:
                    old = {"name": f["name"], "mgmtIp": f["mgmtIp"], "seen": {"how": ["snmp"], "ports": [], "services": []}}
                    devices.append(old)
                old["seen"]["how"] = sorted({*old["seen"]["how"], "snmp"})
                old["seen"].setdefault("says", {})["snmp"] = f["model"][:60]
            elif old:
                f["seen"] = old["seen"]
                f["seen"]["how"] = sorted({*f["seen"]["how"], "snmp"})
                f["name"] = f["name"] or old["name"]
                old.clear()
                old.update(f)
            else:
                f["seen"] = {"how": ["snmp"], "ports": [], "services": []}
                devices.append(f)
        if not names:
            label = {d["name"]: d["mgmtIp"] for d in devices}
            for d in devices:
                for n in d.get("neighbors", []):
                    n["remoteDevice"] = label.setdefault(n["remoteDevice"], n.get("remoteIp") or f"neighbor-{len(label) + 1}")
                    n.pop("remotePlatform", None)
                    for k in ("localPort", "remotePort"):   # people put names in port labels too
                        if not PORT_NAME_RE.fullmatch(n[k]):
                            n[k] = "Port"
                for i, p in enumerate(d.get("interfaces", [])):
                    if not PORT_NAME_RE.fullmatch(p["name"]):
                        p["name"] = f"Port{i + 1}"
                d["name"] = d["mgmtIp"]
    return {"schema": SCHEMA, "collectedAt": datetime.now(timezone.utc).isoformat(), "source": "range-scan",
            "scan": {"range": str(net), "gateway": gateway if gateway and ipaddress.ip_address(gateway) in net else "", "seconds": round(time.time() - began), "triedSnmp": bool(community), "by": hashlib.sha256(key + b"computer").hexdigest()[:10]},
            "devices": devices}


def start_scan(args):
    """work out what to scan, and make sure the person running this agrees"""
    nets = own_networks()
    gateway, dev = default_route()
    if not args.allow_vpn and (TUNNEL_RE.match(dev) or any(n["tunnel"] for n in nets if n["name"] == dev)):
        sys.exit(f"Refused: this computer's traffic goes through '{dev}', which is a VPN or a virtual connection, so this may not be your own network. If a VPN is on, turn it off and run this again. If that connection really is your own network, add --allow-vpn.")
    if args.allow_vpn:
        nets = [{**n, "tunnel": False} for n in nets]
    near = [n for n in nets if not n["tunnel"] and n["net"].num_addresses > 2 and any(n["net"].subnet_of(p) for p in PRIVATE)]
    near.sort(key=lambda n: n["name"] != dev)
    text = args.range
    if not text:
        if not near:
            odd = ", ".join(n["name"] for n in nets if n["tunnel"])
            sys.exit("This computer is not on a private network. Connect to the network you want to scan and run this again."
                     + (f" Only VPN or virtual connections were found ({odd}). If one of them really is your own network, add --allow-vpn." if odd else ""))
        n = near[0]
        guess = n["net"] if n["net"].num_addresses <= MAX_HOSTS else ipaddress.ip_network(f"{n['ip']}/24", strict=False)
        if not sys.stdin.isatty():
            sys.exit(f"Refused: say which network to scan, for example --range {guess} --confirm-authorized")
        print(f"\nThis computer is on {guess} ({n['name']}, router {gateway or 'unknown'}).")
        print("Scan only a network that is yours, or that its owner has allowed you to scan.")
        if input(f"Type yes to scan {guess}: ").strip().lower() != "yes":
            sys.exit("Nothing was scanned.")
        args.confirm_authorized, text = True, str(guess)
    net, why = check_range(text, nets, args.allow_routed)
    if not net:
        sys.exit("Refused: " + why)
    if not args.confirm_authorized:
        sys.exit("Refused: pass --confirm-authorized to confirm the network is yours or that its owner allows this scan.")
    own = next((n for n in near if net.subnet_of(n["net"]) or ipaddress.ip_address(n["ip"]) in net), near[0] if near else {"ip": "0.0.0.0"})
    community = os.environ.get(args.community_env, "") if args.community_env else args.community
    return scan_range(net, own, gateway, community, not args.no_names)


def main() -> None:
    p = argparse.ArgumentParser(description="Network Atlas: read-only network scanner and collector (v2)")
    p.add_argument("--confirm-authorized", action="store_true", help="Required unless you answer the question: the network is yours, or its owner allows this")
    p.add_argument("--mode", choices=["scan", "snmp", "ssh"], default="", help="scan a range (the default), or read only the --seeds over SNMP or SSH")
    p.add_argument("--range", default="", help="Network to scan, for example 192.168.1.0/24 (1,024 addresses at most)")
    p.add_argument("--no-names", action="store_true", help="Leave device names out of the file")
    p.add_argument("--allow-routed", action="store_true", help="Scan a private network this computer is not on itself")
    p.add_argument("--allow-vpn", action="store_true", help="Run even though a VPN is on")
    p.add_argument("--seeds", default="", help="Comma-separated addresses to read with --mode snmp or ssh")
    p.add_argument("--community", default="", help="SNMPv2c read-only community (stays in your shell history; prefer --community-env)")
    p.add_argument("--community-env", default="", help="Environment variable that holds the SNMPv2c community")
    p.add_argument("--user", default="admin", help="SSH username (for --mode ssh)")
    p.add_argument("--vendor", choices=["cisco", "arista", "juniper", "aruba"], default="cisco")
    p.add_argument("--out", default="", help="File to write (by default next to this script, a scan with its date, so an earlier scan is kept to compare with)")
    args = p.parse_args()
    mode = args.mode or ("snmp" if args.seeds else "scan")
    if args.community_env and mode != "ssh" and not os.environ.get(args.community_env):
        sys.exit(f"Error: environment variable {args.community_env} is empty or unset.")
    if mode == "scan":
        snap = start_scan(args)
    else:
        if not args.confirm_authorized:
            sys.exit("Refused: pass --confirm-authorized to confirm you own or have permission to inspect these devices.")
        seeds = [s.strip() for s in args.seeds.split(",") if s.strip()]
        if not seeds:
            sys.exit(f"Error: --mode {mode} needs --seeds with the addresses to read.")
        if mode == "snmp":
            snap = collect_snmp(seeds, os.environ.get(args.community_env, "") if args.community_env else (args.community or "public"))
        else:
            snap = collect_ssh(seeds, args.user, args.vendor)
    name = f"network-scan-{time.strftime('%Y-%m-%d-%H%M')}.atlas-collector.json" if mode == "scan" else "discovered-network.atlas-collector.json"
    args.out = args.out or os.path.join(os.path.dirname(os.path.abspath(__file__)), name)
    try:
        os.remove(args.out)
    except OSError:
        pass
    with os.fdopen(os.open(args.out, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        json.dump(snap, f, indent=2)
    if mode == "scan":
        for d in snap["devices"]:
            print(f"  {d['mgmtIp']:<15}  {d['name']}")
        print(f"{len(snap['devices'])} devices found in {snap['scan']['seconds']} seconds.")
    print(f"Saved {os.path.abspath(args.out)}\nOpen it in Network Atlas: File > Discover & map live network (Live Ops)... > Scan a Network.")

if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit("\nStopped. Nothing was saved.")
`;
