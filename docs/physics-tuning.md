# Physics tuning basis

All simulation distances use meters and seconds. Tunable movement, combat,
economy, and round values originate in `packages/shared/src/data/rules.json`;
`packages/shared/src/config.ts` only converts seconds into fixed-tick counts and
exposes typed immutable views. Gameplay code must not duplicate the values.

## High-confidence public values

| Parameter | Value used | Basis |
| --- | ---: | --- |
| Rifle-equipped run speed | 5.4 m/s | Current weapon stat tables list 5.4 m/s for rifles such as the Vandal. |
| Ground acceleration | 18.75 m/s² | Community video-derived measurement. |
| Release friction | `speed * exp(-3.3t) - 28.6t` | Community video-derived curve: scale 3.3/s plus flat 28.6 m/s². |
| Jump height | 1.2 m | Community video-derived measurement. |
| Gravity | 21 m/s² | Community video-derived measurement. |
| Jump impulse | 7.098 m/s | Derived measurement; also agrees with `sqrt(2 * 21 * 1.2)`. |
| Standard bullet tag | 72.5% speed reduction | Riot's patch 3.0 notes. The retained-speed multiplier is 0.275. |
| Weapon accuracy deadzone | 27.5% of max movement speed | Riot's patch 3.0 notes. |
| Spike plant / defuse / detonation | 4 s / 7 s / 45 s | Publicly measured live-game timings. |
| Defuse checkpoint | 3.5 s | Halfway checkpoint retained after interruption. |
| Rope minimum spread | 65% of walking spread | Riot patch 6.11 ascender accuracy rule. |

Primary references:

- [Valorant Physics, Derived (community measurement)](https://www.reddit.com/r/VALORANT/comments/utc7qf/valorant_physics_derived/)
- [VALORANT patch 3.0 notes (Riot)](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-3-0/)
- [Vandal weapon statistics](https://valorant.fandom.com/wiki/Vandal)
- [VALORANT patch 6.11 notes (Riot)](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-6-11/)
- [Spike timing guide](https://dotesports.com/valorant/news/everything-you-need-to-know-valorant-spike)

## Deliberate approximations

- The simulation starts at 64 Hz because that is the project requirement, even
  though VALORANT's public production-server target is 128 Hz. Tick rate is one
  constant so a later 128 Hz experiment is localized.
- Walk speed is 60% of equipped run speed; crouch speed is 2.5 m/s. Public sources
  are less consistent for these, so they remain explicit tuning values.
- Capsule dimensions (0.4 m radius, 1.8 m standing, 1.48 m crouched) and eye heights
  are game-feel approximations. They must be validated against the real CAD map.
- Maximum stair/ledge step-up is 0.45 m. The generated 0.2 m collision
  heightfield samples the full capsule footprint, so taller rises behave as walls
  identically in client prediction and server authority.
- Standard tag duration remains 0.5 s until instrumented comparison can separate
  the slow ramp, hold, and recovery phases. Long-range shotgun tagging is a distinct
  30% slow over 0.5 s and belongs in weapon data, not the base movement constant.
- Crouch transition time (0.276 s) and air acceleration (3.75 m/s²) are provisional
  feel targets and must remain covered by regression tests when tuned.
- Rope climb speed is currently 4 m/s. Public sources confirm that ascenders
  reach maximum speed immediately, but do not publish a stable world-unit speed;
  keep this as a tested, data-driven tuning value rather than hard-coding it in
  movement logic.

## Regression targets

- Full 5.4 m/s rifle strafe to rest: at most 10 ticks (156.25 ms at 64 Hz) and
  under 0.35 m travel. The accuracy threshold is crossed earlier; full rest is
  quantized above the community-measured continuous-time value.
- Counter-strafe: no slower than key release.
- Jump apex: approximately 1.2 m above the floor.
- Identical state plus identical command stream: identical output state.
