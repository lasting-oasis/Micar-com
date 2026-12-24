# Physics research (Pool)

Received 2026-12-24 from the owner. Source reports: MiCar World Review (pages 4 to 8), MiCar World AAA Playbook (pages 6 to 10) and the
Rival Lab page, all on revision `6e093952`. They are not in the repo. **It describes the game's current physics (`apps/sim`), not
`packages/physics`.** The comparison with the new engine is in `physics-core-handoff.md`.

## Recommendation

Simcade physics: believable vehicle dynamics with accessible controls and browser-friendly performance. Keep MiCar's existing physics
foundation at first and bring in independent wheels, suspension, differentials and better tyres progressively.

| System | Current implementation | Recommended improvement |
| --- | --- | --- |
| Tire physics | Front and rear axle calculations | Independent four-wheel grip and slip |
| Weight transfer | Longitudinal load transfer | Lateral transfer, body roll and suspension dynamics |
| Drivetrain | Simplified torque distribution | Differentials, wheel inertia and clutch behavior |
| Suspension | Limited physical response | Springs, dampers, anti-roll bars and suspension travel |
| Engine | Torque curves and simplified RPM behavior | Engine inertia, realistic load and throttle response |
| Transmission | Simplified gear changes | Clutch engagement, drivetrain losses and shift dynamics |
| Drifting | Artificial grip and drivetrain adjustments | Slip-angle-based drifting with adjustable assists |
| Aerodynamics | Basic drag and downforce | Speed-sensitive aerodynamic balance |
| Road surfaces | Limited surface interaction | Individual wheel contact, curbs, grass, gravel and wet roads |
| AI physics | Separate simplified driving model | Grip-constrained braking and cornering |
| Electric vehicles | Inconsistent drivetrain representation | Motor torque, regeneration and single-speed gearing |

## Measured on the old physics

- 339 of 375 catalog cars share seven fallback profiles; all 40 EVs had six gears.
- Corvette 0-60 in 5.15 s from rest (published Stingray test 2.8 s with rollout; equipment differs), quarter mile 12.85 s (11.2 s).
- Mustang 498 to 662 hp: 0-60 only 5.60 to 5.51 s, almost nothing in the first 60 feet; tires alone 4.87 s.
- Grip yaw rate at 20 m/s only 24.4 to 26.2 deg/s across five rentals, so cars feel alike.
- Drift mode forces a 30/70 split even on front-drive cars: make it a named assist.
- Rivals peak at 4.60 g of estimated cornering demand. Planning corners for 1.00 g cut the median peak from 2.94 to 1.61 g; a 15% speed cut
  hardly helped.
- At 15 fps only 7.5 s are simulated per 10 s.

## Tests it asks for

Constant circle both ways, lane change, split-grip braking, lift mid-corner, reverse parking turn, and the same input at 30 to 240 Hz.

## What to study

| Reference | What to learn |
| --- | --- |
| Gran Turismo 7 | Vehicle individuality, suspension behavior and tire feedback |
| Forza Motorsport | Contact physics, telemetry and surface-dependent grip |
| Forza Horizon 5 | Accessible open-world handling |
| Need for Speed | Handling assists, drifting and driving sensation |
| Just Cause 4 | Computationally efficient, designer-friendly tire modeling |

Not done yet: comparing with Rapier, Jolt Physics, NVIDIA PhysX vehicle dynamics, and the Pacejka and brush tire models.
