# REQ and migration registry

One place for the next free numbers. A thread that needs a number edits THIS file on its own branch in the same commit
as its work (take the numbers, bump "next free", add a row). Two threads taking the same number conflict on this file
when the train merges, which is the point: the release thread resolves it before CI. Never reuse a number.

## Next free (Dec 13 2026 21:20Z)
- REQ: 1149 (1148 = 7xbllr role agents on the server, no migration; 1145 = lead auto-reply fix; 1141-1147 may be used on branches Dec 13)
- Migration: 6772 (unchanged)

## Next free (Dec 13 2026 03:30Z)
- REQ: 1137
- Migration: 6772 (6771 REQ-1059 heal cron one scan, 6748 guides reminders, 6746 extension is rental, 6747 referral share each period, 6741 waivers, 6745 app alerts, 6750 owner, 6760-6762 field cards, 6770 free, 6685 pay fix)

## Next free (Dec 12 2026 16:20Z)
- REQ: 1144 (1143 = 4gb4n1 App Store review checklist, no migration; 1142 = 4gb4n1 Apple relay renter notice, no migration; 1141 used; 1140 = w6c5ck lines paid one balance; 1129-1133 seen on branches Dec 13; 1127 = svgzz1 no manual owner taps; 1109-1115 seen used on branches Dec 12 19:50Z; 1121 = offer total hotfix, no migration)
- Migration: 6771 (6770 w6c5ck REQ-1140; 6760-6761 seen used Dec 13; 6740 svgzz1 payout waiting-on; 6741 req663 waivers; 6750 svgzz1 no manual owner taps)

## Migration blocks in use
| Block | Owner (thread) | Note |
|---|---|---|
| 6665-6669 | 1tidxm | REQ-1084 6665, REQ-1088 6666 |
| 6670-6672 | alerts-stay-on | REQ-1101 uses none |
| 6673 | nw1j97 | REQ-1086 live map |
| 6674 | mvz83z | REQ-1087 text leads, alerts (live in 4yi) |
| 6675 | m1890m | REQ-1089 winter tire guides |
| 6678-6679 | irs1bt | REQ-1096 Lens, REQ-1097 Watch |
| 6680-6689 | xrqig2 | REQ-1008 payroll, REQ-1080 staff pay (6680-6683 used) |
| 6690 | svgzz1 | REQ-1060/1061 owner payout gate (live in 4yi) |
| 6691-6692 | jf29vp | REQ-1098 photo metadata |
| 6693-6694 | c642qt | REQ-1100 alert cleanup |
| 6695 | 8kyjzc | REQ-1102 new-car email gate |
| 6696 | a1nu0i | REQ-1095 chat handoff offline |
| 6697 | s04vnw | REQ-1059 photo_standard fleet read |
| 6698 | mvz83z | REQ-1103 Urgent only when a person waits |
| 6699 | mvz83z | REQ-1104 daily confirmation text and email |
| 6700 | mvz83z | REQ-1087 corrective: job_staff_alerts format fix (live in 4z) |

| 6740 | svgzz1 | REQ-1061 addendum: owner portal payout waiting-on list |
| 6750 | svgzz1 | REQ-1127 no manual owner taps |
| 6770 | w6c5ck | REQ-1140 lines paid whatever path paid them, one owed figure, cancel_pay_link by booking or int_ id |
| 6701 | mvz83z | REQ-1087: connected call answers waiting text, lead alert masks number |
| 6730-6739 | xi7bua | REQ-1120 handover photo catch-up (one screen for bulk photos, GPS, Check flag, push) |
| 6702 | 8kyjzc | REQ-1105 marketing audience reach (past customers) |
| 6703-6704 | iqyd8g | REQ-1106 request becomes instant booking when profile complete (they also hold 6710-6711 in an older head: use 6703/6704) |
| 6705 | c642qt | REQ-1108 auto-checkout / open staff tasks |
| 6715-6719 | e-Transfer checkout thread | REQ-1107 renter picks credit, debit or e-Transfer |

| 6715-6719 | w6c5ck | REQ-1107 pay choice 6715, guides 6718; REQ-1110 signature check 6716; REQ-1111/1112 e-Transfer matcher 6717; REQ-1115 authorized card kept 6719 |
| 6731 | vvvz8m | REQ-1125 Airwallex wallet balance and short-wallet payout guard |
| 6722 | 4eSoUx (Sauga comparison) | REQ-1118 Sauga City Rentals comparison terms (data only) |

## Recent REQs
1080 xrqig2 staff pay; 1086 nw1j97 map; 1087 mvz83z alerts; 1088 1tidxm alert pages; 1089 m1890m tire; 1090 free;
1091 c642qt auto-close guard (6676); 1092 c642qt insurer-confirmed (6677); 1093 mrt5gs rater rules; 1094 free;
1095 a1nu0i chat; 1096/1097 irs1bt; 1098 jf29vp; 1099 dft002 scheduled jobs; 1100 c642qt; 1101 8tf9vh push self-heal;
1102 8kyjzc; 1103/1104 mvz83z.
1121 2izcyn offer-form total typed: plain arithmetic, never stuck on "Working out" (hotfix, no migration).
1134 mrt5gs due-back reminders by text and email (6557).
6676 and 6677 (REQ-1091/1092, c642qt) are taken too.

1124 8tf9vh Not opened once (6723); 1125 vvvz8m Airwallex wallet (6731); 1126 xyn8lo ad- rename (no migration); 1127 owner no manual taps (6750); 1129 ic76bb field expense cards (6760-6762, gated off); 1130 xrqig2 staff pay correction (6685); 1131 7es9jg app role-fit and maps (no migration); 1132 1dwcnq app bottom tabs; 1133 1dwcnq app alerts instead of texts (6745); 1134 mrt5gs reminders by text (6557); 1135 svgzz1 extension entered as a fee is rental (6746); 1136 svgzz1 referral share each period (6747). 1118 Sauga (6722), 1120 handover catch-up (6730), 1121 offer total, 663 waivers (6741).

## Rules
- DB test budget is full (215): fold new tests into existing 99_ files. Unit files budget 400: fold too.
- Out-of-order migration numbers are fine: the deploy applies unapplied migrations by version. A migration that needs a
  function from a later number must be numbered after it (6608 failed on a fresh DB for that reason, now 6690).
- An applied migration is never edited: write a new one.
