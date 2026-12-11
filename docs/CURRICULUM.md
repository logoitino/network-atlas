# Network Atlas curriculum

Network Atlas is an offline simulator for learning and practice. Completion shows that activity steps were recorded in the simulator. It is not an industry certification, official site training, permission to work on live equipment, or a practical sign-off.

## How a lesson should work

1. **Show the goal.** Name the device or service, what the learner is trying to accomplish, and what success looks like.
2. **Practice on a safe topology.** Give one instruction at a time and point to the actual device, port, or control. Let learners ask for a hint, a demonstration, or an assisted change. Keep assisted work distinguishable from learner work.
3. **Prove the result.** Observe the cable, address, route, packet, counter, or denied flow. Check success and failure cases. A command being accepted is not evidence of a working network.
4. **Try a variation.** Change the vendor, topology, or failure cause where the lab supports it. Let experienced learners start at the right level and find the same reference without replaying the beginner course.

## Coverage map

These are curriculum areas, not claims that every topic has a complete lab. The **Learning path** in the app gives the recommended chapter order and runnable activities. The Handbook, Protocol Lab, and Troubleshooting Academy give more ways to practice.

| Chapter | Practice already available | Expand next |
|---|---|---|
| Day one | Cables and ports, IP addressing, ping, switching, routing, DHCP, saving, repairing an address fault, ARP & default-gateway troubleshooting | Diagnose a wrong subnet mask vs. a wrong gateway without hints. |
| Home | ISP handoff, Wi-Fi, guest separation | Diagnose DNS vs. IP connectivity; test a guest isolation failure. |
| Small office | VLANs, 802.1Q, device access, ACLs | Tie a least-privilege policy to allowed and denied traffic and document the evidence. |
| Campus | Spanning tree, link aggregation, gateway redundancy, dual ISPs | Compare vendor behavior from the same initial topology; verify recovery as well as failover. |
| Routing | Static/default routes, OSPF, IPv6 SLAAC and DHCPv6, DHCP relay | Longest-prefix match, route selection, adjacencies, redistribution and loop prevention. |
| WAN | BGP, NAT/PAT, VPNs, SD-WAN, QoS | Route filters, reachability vs. policy, peering hygiene, and WAN fault isolation. |
| Data center | Racking, optics, fiber repair, leaf–spine, EVPN | Optical-budget practice, management-fiber paths, data/power/management plane separation, and automation. |
| Expert | BGP traffic engineering, MPLS L3VPN, 802.1X, multicast, AI pods, colocation, disaster recovery | Observable failure drills, telemetry, change review, rollback, and an evidence-based capstone. |

## Accuracy and release checks

- Keep a claim tied to its scope: **standard**, **vendor/model/software behavior**, **simulator approximation**, **general operational practice**, or **site policy**. Do not present one as another. For example, 802.1Q is an IEEE standard; the command used to configure an access port depends on the vendor and software. A local change-approval policy must cite its owner and effective version; the simulator should not guess it.
- Use primary references such as the [IETF RFC Editor](https://www.rfc-editor.org/), [IEEE 802](https://www.ieee802.org/), or the vendor's manual. The existing claim audit and `FidelityBadge` cover reviewed statements; content without evidence should state its limits rather than claim verification.
- Add a failing board fixture and a passing repair for a troubleshooting activity. Compare the final behavior with the lesson text and each supported device dialect. Note what needs real gear rather than making a fake success condition.
- For a screen change, check keyboard navigation, visible focus, narrow/desktop sizes, reduced motion, and that the guide doesn't obscure the task. Show the current step as the primary action. Keep help optional and make the next chapter explicit.
