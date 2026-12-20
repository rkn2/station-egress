# The Station nightclub egress simulator

An in-browser crowd evacuation model of The Station nightclub fire (West Warwick, Rhode Island, February 20, 2003), made for AE 537 Building Forensics at Penn State. Open the page at https://rkn2.github.io/station-egress/ and nothing needs to be installed.

The site has three pages. `index.html` is the simulator for The Station, `lesson.html` is the class lesson, and `editor.html` lets students trace their own floor plan over an uploaded image and run it. In the simulator students can change the crowd size, the share of people heading for the front entrance, the door widths, the pre-movement time, whether the kitchen door is used, which way two of the doors swing, and the movement model. Each person is drawn as a dot on the plan, a chart tracks the people still inside against the 90 s tenability limit, and finished runs are kept in a list for comparison.

## Sources

Everything about the building comes from Grosshandler, W., Bryner, N., Madrzykowski, D. and Kuntz, K. (2005), Report of the Technical Investigation of The Station Nightclub Fire, NIST NCSTAR 2, Vol. 1.

- The floor plan is simplified from Figure 1-5, and the exit widths are from Table 7-6.
- Occupant densities are from Chapter 6. They are 2.17 people/m² on the dance floor and around the platform, 1.56 in the sunroom and 0.72 in the main bar room.
- The share heading for the front entrance (56% to 66%) and the 90 s limit come from the NIST evacuation analysis.
- Door swings are from Sections 6.4.8 and 7.3.10. Every leaf swung in the direction of egress except the inner leaf at the platform exit, which swung into the club and had knob hardware. NIST found that this door's swing did not delay the evacuation on the night, because fire blocked that exit within about 85 s (Section 8.1).
- NIST's own egress runs (Simulex 188 s and buildingEXODUS 202 s, with 166 and 208 people still inside at 90 s) are the comparison for the "NIST check" scenario.

The NIST floor plan image is a work of the US government.

## How it works

`core.js` is a social-force crowd model with an optional SFPE hydraulic mode, the same engine as the [stadium egress simulator](https://rkn2.github.io/dhs-sentry-egress-twin/). `station.js` builds a 0.1 m grid from a plan, places people and adds the page's own rules to each step. The Station's plan is built from rectangles, and plans from the editor from traced walls, doors and exits, through the same code. `plans/the-station.json` is The Station traced in the editor's format.

The page sets these rules on top of the engine.

- Nobody switches exits on the way out, except at a door that swings in and stays shut.
- Walking speeds follow a normal distribution with mean 1.34 m/s and standard deviation 0.26, with none slower than 0.8 m/s. Slower walkers could not get past the door frames of a 0.91 m door.
- Walls push over a range of 0.15 m instead of the engine's 0.2 m, so people fit through 0.8 m doors.
- Anyone stuck in place for 2 s gets a small random nudge, since the model has no jostling of its own.
- Anyone who ends a step inside a wall goes back to where they were.
- A door that swings in starts shut and opens after 1 s once no more than one person stands in the square its leaf sweeps. Its closer shuts it again after the doorway has been empty for 3 s. People within 5 m of a shut door give up on it after 10 to 30 s and head for their next nearest exit, and anyone nearby comes back when it opens. These times are judgment calls, since nobody has measured them.

There is no smoke, heat, toxic gas, crush or falling in the model, so the times are a best case.

## Checks

`node tests/big.js` runs 20 seeds of each scenario, `node tests/traced.js` compares the traced Station with the hand-built one, `node tests/swing.js 10` runs the door swing cases and `node tests/stress.js` tries extreme settings. With the crowd forces model the NIST check takes 180 to 192 s, close to NIST's 188 to 202 s. Fewer people are still inside at 90 s than in NIST's runs, 123 to 140 against 166 to 208. With everyone going to the nearest exit this plan sends more people out the platform door (about 251) and fewer out the front (about 144) than NIST's models did (about 182 and 213).
