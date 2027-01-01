# Module scope — day-15 modules-campus-edge (set once, Jan 1, 2027)

For each host, the modules its vendor's current data sheet offers for this
exact model **and** that the lab can simulate. Left-out modules name their
reason. A unit is done when its list below is done; the list is not extended
later unless Ian asks.

## c9300-48p — 5 + blank (complete, seatable since before day 15)

Cisco Catalyst 9300 data sheet: C9300-NM-8X (8 × 10G SFP+), C9300-NM-4G
(4 × 1G SFP), C9300-NM-4M (4 × mGig RJ-45), C9300-NM-2Q (2 × 40G QSFP+),
C9300-NM-2Y (2 × 25G SFP28), plus the blank cover. All six seat in the NM
bay. Source: https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9300-series-switches/nb-06-cat9300-ser-data-sheet-cte-en.html

## c9300x-48hx — 4 + blank (complete, seatable since before day 15)

Cisco Catalyst 9300X data sheet: C9300X-NM-8Y (8 × 1/10/25G SFP28),
C9300X-NM-8M (8 × mGig RJ-45), C9300X-NM-2C (2 × 40/100G QSFP28),
C9300X-NM-4C (4 × 40/100G QSFP28; 48HX/48TX/24Y only), plus the blank
cover. All five seat in the NM bay. Same source as C9300.

## c9200-48p — 2 + blank (complete, seatable since before day 15)

Cisco Catalyst 9200 data sheet, Table 3: C9200-NM-4X (4 × 10G SFP+) and
C9200-NM-4G (4 × 1G SFP) for the 48P; C9200-NM-2Y / -2Q fit only the
24PXG/48PXG, which are not in the app, so they are left out. Blank cover
included. Source: https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9200-series-switches/nb-06-cat9200-ser-data-sheet-cte-en.html

## ex4300-48p — 1 + blank (bay added day 15)

Juniper EX4300 hardware documentation: the 24/48-port models
(EX4300-24T/-24P/-48T/-48P and -S/-AFI/-DC variants) take exactly one
uplink module, EX-UM-4X4SFP — 4 ports accepting SFP or SFP+ in any mix
(1GbE and 10GbE side by side). Left out with reason: EX-UM-8X8SFP and
EX-UM-2QSFP fit only the EX4300-32F; EX-UM-4SFPP-MR and EX-UM-2QSFP-MR
fit only the EX4300-48MP — neither switch is in the app. The module is a
field-replaceable unit; Junos names its ports xe-0/2/0–3 (PIC 2, the
faceplate's long-standing convention, kept). Bay `PIC2`, default
EX-UM-4X4SFP. Sources: Juniper EX4300 datasheet
(https://www.juniper.net/us/en/products/switches/ex-series/ex4300-ethernet-switch-datasheet.html);
module/host matrix re-checked Jan 1, 2027 against the EX Series module
guide (https://brightstarsystems.com/product-information/juniper-switches-ex-series-module-guide/).

## ex4400-48p — 3 + blank (bay added day 15)

Juniper EX4400 hardware documentation: every EX4400 model has a single
extension-module slot; the modules are hot-insertable and hot-removable
FRUs. EX4400-EM-4S (4 × 1G SFP / 10G SFP+), EX4400-EM-4Y (4 × 1G SFP /
10G SFP+ / 25G SFP28, MACsec AES-256), EX4400-EM-1C (1 × 40G QSFP+ /
100G QSFP28, channelizable to 10/25G, MACsec AES-256). Nothing left out:
this is the whole family. Junos names: xe-0/2/0–3 for the 4-port cards
(the faceplate's long-standing convention, kept); et-0/2/0 for the 100G
card (same `et-` convention as the rear 100G VC ports et-0/1/0–1 on the
same faceplate). Bay `EM`, default EX4400-EM-4Y (the module most buyers
want: 25G uplinks without giving up the VC ports). Sources: Juniper
EX4400 datasheet
(https://www.juniper.net/us/en/products/switches/ex-series/ex4400-multigigabit-ethernet-switch-datasheet.html);
family details re-checked Jan 1, 2027 against the EX Series module guide
(same URL as above).

## c8300-2n2s-4t2x — serial NIMs only (seatable since before day 15)

Cisco Serial Network Interface Modules data sheet: NIM-2T and NIM-4T
(Smart Serial LFH-26, sync up to 8 Mb/s, DTE/DCE by cable, HDLC/PPP/Frame
Relay) seat in NIM1/NIM2, plus the blank cover. Left out with reason:
every other NIM family (T1/E1, xDSL, LTE, Ethernet-switch) and all SM-X
service modules need per-circuit service simulation (framing/timeslots,
DSL training, radio, DSP) the lab does not model — the serial WAN family
is the one the lab simulates. The two SM bays stay drawn and noted, not
seatable. Source: https://www.cisco.com/c/en/us/products/collateral/routers/4000-series-integrated-services-routers-isr/datasheet-c78-732457.html

## srx1500 — no seatable module (slots drawn and noted, not cableable)

Juniper SRX1500 datasheet: 2 Mini-PIM slots. The Mini-PIM families
(T1/E1, VDSL2/ADSL2+, SFP, LTE) all need WAN-circuit simulation the lab
does not model (same reason as the C8300 SM bays), so the scope list is
empty and the slots stay as the spec says: "noted, not separately
cableable". Seating a Mini-PIM is open work for a later pass, not this
unit's finish line. Source: https://www.juniper.net/us/en/products/security/srx-series/srx1500-firewall-datasheet.html
