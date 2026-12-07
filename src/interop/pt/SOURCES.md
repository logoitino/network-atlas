# Sources for the Packet Tracer interoperability work

Clean-room rule for this directory: **only prose descriptions of the file format and published cryptographic
specifications were read. No implementation source from `pka2xml`, `packet-tracer-pkt-format` / `pkt_core` / `pt9.py`,
`securedypkt`, `pktfile` / `pktctl`, `dsh-ptforge` / `dsh-plugin-pkt`, or any other project was read or copied, and no
Cisco-made file is bundled.** Every fixture under `tests/fixtures/pt/` was hand-written for Network Atlas.

## Format description (prose only)

| Source | Read on | What was taken |
|---|---|---|
| `/tmp/atlas/AUDIT34.md` §5.1 (the owner's research summary, itself sourced from the pages below) | 2026-12-07 | The layering and decode order; the document shape (`PACKETTRACER5` / `PACKETTRACER5_ACTIVITY`, `VERSION`, `NETWORK`, `DEVICES/DEVICE/ENGINE`, `RUNNINGCONFIG`/`STARTUPCONFIG` `LINE` lists, `WORKSPACE` `LOGICAL`/`PHYSICAL`, `LINKS/LINK/CABLE`, drawings); that `.pkt` has no magic header; that legacy PT 4.x/5.x files are a plain qCompress stream |
| packet-tracer-pkt-format on PyPI (project description), https://pypi.org/project/packet-tracer-pkt-format/0.4.1/ | 2026-12-07 | The prose "TL;DR" pipeline: scramble → Twofish-EAX with **key `0x89` × 16, IV `0x10` × 16, 16-byte tag** → XOR each byte with `(len − i)` → Qt `qCompress` (zlib) of UTF-8 XML. Also: the container switchover is PT 5.3.2 → 5.3.3; detection is by the AEAD tag, not a magic number; decoded documents are not always well-formed XML (raw control bytes in IOS banners, a trailing NUL in PT 4.1 files); three root elements exist (`PACKETTRACER5`, `PACKETTRACER5_ACTIVITY`, `PACKETTRACER_ACTIVITY`). **Only the rendered project description was read — no repository, module or source file.** |
| pktfile crate documentation, https://docs.rs/pktfile/latest/pktfile/ | 2026-12-07 | The same four layers stated independently, including the first stage as "the file is reversed and each byte is XOR-ed with `(len − i × len) & 0xFF`", the second XOR as `(len − i) & 0xFF`, the qCompress framing as "a 4-byte big-endian length, then a zlib stream", and that a wrong or damaged file fails the EAX integrity check rather than producing garbage. **Only the rendered doc page was read — no crate source.** |

Nothing was taken from `securedypkt`, `dsh-ptforge`, or the DeepWiki pages for `pka2xml`; their decompiled-function
pages were deliberately not opened.

## Cryptographic specifications (public, implemented from the specification)

| Source | What was taken | How it is verified |
|---|---|---|
| B. Schneier, J. Kelsey, D. Whiting, D. Wagner, C. Hall, N. Ferguson, "Twofish: A 128-Bit Block Cipher", https://www.schneier.com/academic/twofish/ | The algorithm: the q0/q1 4-bit permutation tables, the MDS and RS matrices with their field polynomials, the `h` function, the key schedule, the 16-round Feistel structure with PHT and whitening | `twofish.ts` is checked in `tests/interop-pkt.test.ts` against the published known-answer vectors (the ECB variable-text set at https://www.gnu.org/software/gnu-crypto/vectors/twofish-Ecb_vt.txt plus the all-zero 128/192/256-bit key vectors) |
| M. Bellare, P. Rogaway, D. Wagner, "The EAX Mode of Operation", https://www.cs.ucdavis.edu/~rogaway/papers/eax.pdf | The mode: OMAC/CMAC with the `t`-prefixed block, CTR keyed from `OMAC⁰(N)`, the tag `OMAC⁰(N) ⊕ OMAC²(C) ⊕ OMAC¹(H)` | `eax.ts` is checked against the EAX-AES128 vectors of the paper's Appendix G, run through Node's AES as the block cipher |

`twofish.ts` and `eax.ts` are our own code written from those two papers; no crypto library's source was consulted.

## Verified against a genuine file

The owner supplied one real Packet Tracer file (a NetAcad-style DHCP-snooping / DAI lab, PT `9.0.0.0810`, 65,354
bytes). It is kept in `/tmp/atlas/ptfiles/` and is **not** in the repository or in the tests — it may be Cisco
courseware. It settled the one ambiguity: the first-stage mask is the literal reading `(len − i × len) & 0xFF`, which
is the only candidate whose EAX tag authenticates. With it the whole pipeline decodes that file to its XML, and
`encodePkt(decodePkt(file))` decodes back to the identical document (the container differs only in zlib output).
`tests/fixtures/pt/real-shape.xml` is our own small fixture written in the same shape.

## Not verified

Packet Tracer itself has never opened a file we wrote: `encodePkt` is confirmed only by our own decoder. Only the
modern container was exercised on a real file (PT 9.0.0); the legacy PT 4.1–5.3.2 path is confirmed by our round trip
alone, and `.pka` activity files by our own fixture.

## Legal notes carried from the audit (§5.3 — not legal advice)

- Packet Tracer is a Cisco product; the Cisco EULA restricts reverse engineering except as applicable law permits, and
  Packet Tracer's own terms limit the use of its file types. The decoder is therefore **off by default**, behind a
  settings switch with a one-time notice, and is meant for a user's own files.
- Network Atlas is not affiliated with or endorsed by Cisco. Cisco® and Packet Tracer® are trademarks of Cisco
  Systems, Inc. No Packet Tracer branding, icons or files are bundled.
- An activity's password or lock is never read or bypassed: a protected `.pka` is refused with a message.
