# Tension mechanics research

The research behind the Tension Clock (docs/TENSION_CLOCK.md). It was written for the
Tension Pool, Angry's 2021 version, the same day the design moved to his 2026 Tension
Clock; the rules of the Clock itself are in the design doc and its links.

Researched 2026-11-29. Every claim carries a URL. **[unverified]** means I could not
confirm it from a primary source (rulebook, SRD, the designer's own page); it comes from
secondary summaries or memory. "Primary (local)" means the publisher's book (ALIEN Evolved core) or the Dice So Nice code
in gluniverse-dice, read directly.

---

## Part 1. The Angry GM Tension Pool, exactly

### Source trail (all theangrygm.com, by Scott Rehm)

| Date | Article | What it is |
|---|---|---|
| 2016 | (a Time Pool series on D&D 5E exploration; URL not found) | First version. He says he "crapped out" the first version to meet a deadline. Source: https://theangrygm.com/tension-about-the-tension-pool |
| 2019-07-22 | "Tension on the Road to Elturel" https://theangrygm.com/tension-on-the-road/ | Wilderness travel version (six 4-hour periods a day). |
| 2019-09-18 | "Why'd You Have to Go and Make Things So Complicated?" https://theangrygm.com/making-things-complicated/ | Complication design: types, lists, ladders. |
| 2021-09-15 | "The Angry GM's Tension Pool: A Comprehensive, Definitive, Final Guide" https://theangrygm.com/definitive-tension-pool/ | **The canonical rules.** Has a PDF; reposted three times to fix typos in the odds tables. |
| 2021-09-23 | "Tension About the Tension Pool" https://theangrygm.com/tension-about-the-tension-pool | Answers reader confusion, history, the VTT problem. |
| 2023-05/06 | "Angry Hacks: The Tension Pool" (scheduled) https://theangrygm.com/supplemental-update-2-may-2023 | Listed for early access 2023-05-30, general release 2023-06-06. **[unverified]** whether it shipped or what it changed. |
| 2026-09-08 | "It's About Time (Part I): The Missing Mechanic" https://theangrygm.com/time-pool-part-i/ | Starts a rework that turns it into a universal timekeeping mechanic. Only Part I is up (tag pages https://theangrygm.com/tag/tension-pool/ and https://theangrygm.com/tag/time-pool/ list nothing else). |

The "original ~2018 article" in the brief: I found no 2018 post. The trail runs 2016 (Time Pool), then 2019, then the 2021 definitive guide. A version in his published products (Game Angry, megadungeon) is **[unverified]**: no product page turned up.

### The rules (2021 definitive guide unless noted)

**Kit.** Six ordinary d6, the "Tension Dice". Dice with a unique symbol on the 1 face work too (the symbol counts as a 1). They sit in a container, the "Tension Pool". https://theangrygm.com/definitive-tension-pool/

**The container: visible and audible (the key point for us).**
- "The best Tension Pool container is transparent so everyone can see how many dice are in the pool"
- "made of glass or metal so everyone can hear a nice, clear sound whenever you toss a Tension Die"
  (both https://theangrygm.com/definitive-tension-pool/)
- On VTTs (https://theangrygm.com/tension-about-the-tension-pool):
  - "The big problem is that the Tension Pool literally doesn't work unless everyone can see it."
  - "And it can't be closed or hidden. It always has to be waiting to catch everyone's attention."
  - "The Tension Pool just moves the time tracking to where the players can see it."
  - "VTT means core rules only." (He thinks VTTs can't do it. That is the gap we would fill.)

**Adding a die (Time-Consuming action).** When a player commits to a Time-Consuming action, add one die; add more for very long or complex actions. "As a rule, any action that takes an exceptionally long amount of time given the current game action is Time Consuming." Overlapping actions don't stack; ask the others what they do while they wait. Rule of thumb in a dungeon: one die per room with an encounter that is ransacked, or per three empty rooms explored casually. https://theangrygm.com/definitive-tension-pool/ . Example: "Actively searching for anything at all? That's Time-Consuming. Add a Tension Die." https://theangrygm.com/tension-about-the-tension-pool

**Rolling the pool (Reckless action).** A Reckless action rolls every die currently in the pool. "Generally, Reckless actions are those that ignore danger, risk serious immediate consequences, attract unwanted attention" (https://theangrygm.com/definitive-tension-pool/). Also: "Reckless goes beyond risk-taking. It's ignoring imminent danger or obvious consequences." and "It's flirting with disaster. Deliberately or not." (https://theangrygm.com/tension-about-the-tension-pool). After a Reckless roll the dice go back into the pool, which keeps growing.
- **Empty pool:** "If there are no Tension Dice currently in the Tension Pool, pick up one Tension Die and roll it" (it is not added).
- **Both at once:** an action that is Time-Consuming and Reckless adds a die first, then rolls.
- **Dawdling:** there is no separate "players are dawdling" rule. The closest is the 2019 dungeon example: standing around at an intersection arguing "might also attract attention. Roll the pool." That is just the Reckless rule. https://theangrygm.com/tension-on-the-road/

**What a 1 means.** "Whenever you roll the pool, if any dice show a '1,' that means a Complication arises." (https://theangrygm.com/making-things-complicated/). A Complication never changes the outcome of the action that triggered it (https://theangrygm.com/tension-about-the-tension-pool).

**Full pool and reset.** Adding the sixth die makes you roll all six, then set them aside: the pool starts empty again. "You can NEVER not roll the pool after there's six dice." (https://theangrygm.com/making-things-complicated/). "Never take the Tension Dice out of the Pool without rolling them." If the pool holds five dice and an action that is both Time-Consuming and Reckless adds the sixth, the GM may roll twice or just clear. Moving to a smaller time scale clears the pool, by rolling it. https://theangrygm.com/definitive-tension-pool/

**Odds of at least one Complication** (https://theangrygm.com/definitive-tension-pool/): 1 die 16.7%, 2 dice 30.6%, 3 dice 42.1%, 4 dice 51.8%, 5 dice 59.8%, 6 dice 66.5%.

**Combat, social, action.** "During battles, chases, negotiations, and other action-packed encounters, ignore the Tension Pool." It is for the slower phases: exploration, investigation, travel, downtime. Social scenes count as action-packed (negotiations), so there are no separate social rules. https://theangrygm.com/definitive-tension-pool/

**Time Pool variant (the "every 10 minutes" version).** Dice go in as in-game time passes, whatever the players are doing. Scales (https://theangrygm.com/definitive-tension-pool/):
- Minutes and Hours: 10 minutes a die, 1 hour a pool.
- Hours and Days: 4 hours a die, 1 day a pool (wilderness travel).
- Days and Weeks: 1 day a die, 1 week a pool (so a six-day week, which he waves off).
- Round actions up to the next increment. Ongoing effects (spells, light) can be stepped down each time the pool clears instead of being timed exactly.
- The 2019 complications article also gives about 10 seconds a die for a seconds-scale scene. https://theangrygm.com/making-things-complicated/
- 2026 Part I: "a die represents about ten minutes of in-game time", so a cleared pool is about an hour; for risky actions "you immediately roll whatever Tension Dice are in the Tension Pool, checking for a Complication". https://theangrygm.com/time-pool-part-i/

**Rests and downtime.** A long rest or uneventful travel is time passing, so it fills a Time Pool; at Days and Weeks a week of recuperation is one full pool. https://theangrygm.com/definitive-tension-pool/ . The pool runs on across actions and downtime, not per scene. https://theangrygm.com/tension-about-the-tension-pool

**Wilderness version (2019)** (https://theangrygm.com/tension-on-the-road/): a day is six 4-hour periods (Dawn 4 to 8 AM through Predawn 12 to 4 AM). "You roll a full pool to see if the travel is interrupted": 6d6 at the start of each travel day. An unsafe activity rolls dice "based on the time of day", from 1d6 at Dawn to 6d6 at Predawn. Camping unsafely (or with no watch) is two rolls, 5d6 and 6d6. Seasons shift how many periods are light, twilight or dark.

**Complications.**
- Nature: risk, cost, loss or sacrifice; annoyances, not disasters; anything major must be avoidable at a cost; rewards are trivial ("nominal XP and pocket-change treasure"). They land soon enough that the players see the link to their own actions. https://theangrygm.com/definitive-tension-pool/ , https://theangrygm.com/making-things-complicated/
- Five types (https://theangrygm.com/making-things-complicated/):
  1. **Encounters:** creatures or NPCs wandering on their own, not necessarily a fight.
  2. **Flavor Effects:** warning signs with no mechanical effect (bleeding walls, distant moans, a bat swarm).
  3. **Hazard Cards:** immediate damage, conditions or a hazardous area (an icy wind that puts out the lights).
  4. **Global Effects:** lasting penalties from the antagonist or setting (a miasma: −Wisdom saves).
  5. **Plot Developments:** the alert status rises, the antagonist appears.
- Building the list: a list, a random table, or a **Ladder** (an ordered sequence that escalates). Write about twice as many entries as you expect to need. "75% monsters" works out to roughly a 50% chance of a wandering monster an hour in a major dungeon. https://theangrygm.com/making-things-complicated/
- Rarity table, 1d8 + 1d12 (https://theangrygm.com/definitive-tension-pool/): 2–4 Very Rare/Extreme, 5–6 Rare/Major, 7–8 Uncommon/Moderate, **9–13 Common/Minor**, 14–15 Uncommon/Moderate, 16–17 Rare/Major, 18–20 Very Rare/Extreme. An "advanced" table maps every total to a tier.
- The brief's list ("encounter, environmental hazard, resource depletion, time-sensitive expiry"): encounter and hazard are his. Resource depletion and expiry are Necropraxis's hazard die results (Part 2), not Angry's, apart from his "decrement durations when the pool clears" note.

**Why it works (his account).** Players "game" it in ways that make them act like their characters under pressure, and it pays off efficiency more than it tracks time (https://theangrygm.com/definitive-tension-pool/ , https://theangrygm.com/time-pool-part-i/). "I like to keep my players on edge." Hidden rolls make players assume the worst ("Keeping the Tension Pool rolls hidden usually causes the players to assume …"). https://theangrygm.com/tension-about-the-tension-pool . His "biggest regret … is that I didn't spend nearly enough time on Complications". https://theangrygm.com/time-pool-part-i/

**What he admits is unclear** (https://theangrygm.com/tension-about-the-tension-pool): the rules changed several times without explanation, and whether an action is Time-Consuming or Reckless is the GM's call (different GMs will differ). Used purely as a monster generator it can swamp a party; add harmless monsters.

---

## Part 2. Similar mechanics

Each entry: core loop · physical/visual object · trigger · output · what to steal.

### OSR encounter and hazard dice
- **Overloaded encounter die**, Brendan S, Necropraxis (2014-02-03), https://necropraxis.com/2014/02/03/overloading-the-encounter-die/ . Loop: roll a d6 "when the party moves into a new area or spends time on an exploration activity". 1 Encounter, 2 Percept (clue or spoor), 3 Locality (context timer: rising water, a stalker closing in), 4 Exhaustion, 5 Lantern, 6 Torch; "ignore results above 3 for the first 6 or so turns". **Steal:** one die face answers *what* went wrong as well as *whether*, so a 1 is never the only interesting face.
- **Hazard System v0.2/v0.3**, Necropraxis, https://www.necropraxis.com/2017/11/22/hazard-system-v0-3/ (v0.2 https://necropraxis.com/2014/12/23/hazard-system-v0-2/). Generalises the overloaded die; it "deploys threats, manages resources such as light, and keeps time". v0.3 runs higher = better: 1 Setback, 2 Fatigue, 3 Expiration, 4 Locality, 5 Percept, 6 Advantage, read per turn type (dungeon, wilderness, haven, combat; in combat it replaces initiative). **Steal:** one die vocabulary read per context, and a face 6 that gives the players something.
- **Errant Event Die**, Ava Islam, SRD https://funkaoshi.github.io/errantsrd/SRD/3-core-procedures.html . A d6 every travel, exploration and downtime turn (rolled after actions are declared; in downtime, before). Categories: encounter, delay, resource use, local effect, clue, free. **Positive and negative Event Dice:** "For positive Event Dice, roll all the Event Dice and take the highest result; for negative Event Dice, take the lowest." They cancel one for one; encumbrance adds negative dice. **Steal:** dice of two colours that cancel, a visible tug-of-war in the tray.
- **Alarm Die**, W. F. Smith, Prismatic Wasteland, https://www.prismaticwasteland.com/blog/exploding-the-encounter-die . Rolled hourly. The die *grows* d4 → d8 → d12 → d20 when the party is loud, violent or raising the stakes; drops two steps on a rest; resets on leaving. Results: nothing / duration / omen / encounter / treasure-die step-up. **Steal:** tension shown as a die getting physically bigger and heavier, not only as more dice.
- **Liminal Horror encounter die**: d6 per exploration turn, 1 = encounter. https://liminalhorrorrpg.com/srd-encounter-procedures/ (minimal baseline).
- **Hot Springs Island / "Questing Beast style" hazard dice**: **[unverified]**. Hot Springs Island uses 3d6 multi-column encounter tables (community copy https://chartopia.d12dev.com/chart/1273). I found no hazard die procedure of its own. "Questing Beast" (Ben Milton) popularised the Necropraxis die on video, but I didn't find a primary page.

### Resource attrition
- **Usage Die**, The Black Hack (David Black). A consumable carries a die; after use, roll it, and on 1–2 it steps down d20 → d12 → d10 → d8 → d6 → d4 → gone. https://wiki.rpg.net/index.php/The-Boring-Hack , https://blackswordhack.github.io/13glossary.html **[unverified against TBH's own text]**. **Steal:** a die that visibly shrinks; the inverse of the pool, and a good look for supplies or light.
- **ALIEN supply roll**, Free League. "rolling a number of stress dice equal to the current air, ammo or power rating, up to a maximum of six dice. For every [facehugger] rolled, the supply rating of the item is decreased by one." Primary (local): ALIEN Evolved core, ch. 2. **Steal:** the same six-die pool shape, used for attrition.
- **Forbidden Lands resource dice** (Free League): food, water, arrows and torches carry D6–D12 dice that step down on a 1–2. **[unverified]**; only the dice set contents were confirmed: https://www.waylandgames.co.uk/forbidden-lands-custom-dice-muh051559
- **Torchbearer Grind**, Burning Wheel HQ. Every 4th turn of the adventure phase each character takes the next condition (Hungry/Thirsty → Exhausted → Angry → Sick → Injured → Afraid → Dead); light sources burn out over set turns. https://www.scribd.com/doc/296038764/Torchbearer-GM-Sheet , https://www.unseenservant.us/forum/viewtopic.php?p=457877 **[unverified, secondary]**. **Steal:** a turn counter that ticks round to a fixed beat everyone knows is coming (the predictable dread of "turn 4").
- **Shadowdark torch**, The Arcane Library. A torch burns "for one hour of real time"; time in the world passes at the pace it passes at the table, except when the GM fast-forwards. https://thealexandrian.net/?p=52539 , https://www.enworld.org/threads/time-in-shadowdark.706543/ (secondary). House rule: one hour minus 1d12 minutes so the burn-out can't be predicted. https://slyflourish.com/shadowdark_house_rules.html?rss=1 . **Steal:** an optional real-time drip into the pool; a visible fuse that runs while players dither.
- **Mouse Guard** (Luke Crane): weather and twists (conditions) after failed tests. **[unverified]**: no primary source fetched.

### GM-side currency that builds up in view
- **Doom Pool**, Marvel Heroic Roleplaying / Cortex (Cam Banks, MWP). Starts at 2d6. It grows when players roll 1s (opportunities): the Watcher adds a d6 or steps up a die. Rolled as the opposition; the Watcher spends dice to add to villains' rolls, and (from memory) spends 2d12 to end a scene **[unverified]**. Resets each Act. https://es.scribd.com/document/232936392/Watcher-Cheat-Sheet , https://critical-hits.com/blog/2012/03/01/learning-to-play-marvel-heroic-roleplaying (secondary). **Steal:** accumulated tension becomes ammunition the GM visibly spends, so players watch the GM's hand hover over it.
- **Daggerheart Fear**, Darrington Press SRD 1.0 https://rules.omnisgm.com/en/daggerheart/srd-1.0/gmguide/ . "You start a campaign with 1 Fear per PC in the party." "You gain Fear whenever a PC rolls with Fear, the PCs take a rest (see: Downtime), or when an ability or effect tells you to." "You can never have more than 12 Fear at one time." Spent to interrupt and seize the spotlight, make an extra GM move, use adversary or environment Fear Features, or add an adversary's Experience. "Fear carries over between sessions." **Steal:** a hard cap and public tokens, and the rule that a token costs something in the story whenever it leaves. The studio's own `gluniverse-daggerheart` makes this directly relevant.
- **Genesys / Star Wars FFG Destiny Pool**: each player rolls a Force die at session start to seed a fixed pool of two-sided tokens. Players spend light side points and the GM dark; a spent point flips to the other side once the action resolves. https://sw-eote-srd.vercel.app/core-rules/destiny-points (fan SRD). **Steal:** a token that *flips* when used: every spend hands the other side ammunition, a lovely physical beat.
- **Tales of the Valiant Doom** (via a Foundry module): Doom is added on PC natural 1s and NPC natural 20s, and spent on advantage or extra actions. https://foundryvtt.com/packages/black-flag-doom-panel **[rule unverified]**
- **Savage Worlds bennies** and **Fate points**: a token economy (players spend to reroll or invoke; the GM pays them out for complications and compels). Well known; no primary fetched **[unverified]**. **Steal:** a token sliding across the table from GM to player is a strong tactile moment.
- **Kids on Bikes adversity tokens**: gain one on a failed roll, spend for +1 each after rolling. https://jakeao.github.io/Autumn-Hollow/info/mechanics/adversity-tokens (fan) **[unverified]**.
- **Fellowship / Brindlewood "Doom" tokens**: **[unverified]**. I found no doom-token rule in either. Fellowship's Overlord "advances their plans" (https://projects.inklesspen.com/fatal-and-friends/mors-rattus/fellowship/); Brindlewood's core loop is the Theorize move. The brief may be thinking of a Carved-from-Brindlewood or other PbtA game.

### Progress tracks and clocks
- **Blades in the Dark progress clocks and Devil's Bargain** (John Harper). A segmented circle (4, 6 or 8 segments) ticked as trouble or effort advances; when full, the thing happens. Devil's Bargain: the GM or any player offers +1d in exchange for a complication the player is always free to refuse. https://raw.githubusercontent.com/amazingrando/blades-in-the-dark-srd-content/master/Blades-in-the-Dark-SRD.md , https://roll20.net/compendium/BITD/Progress%20clocks . **Steal:** a *named* threat ("Guards alerted 3/6") beats an anonymous pool; the bargain lets players put dice in by choice for a bonus.
- **Ironsworn momentum and progress tracks** (Shawn Tomkin). Ten-box progress tracks fill in ticks (4 ticks a box); a progress roll is 2d10 against filled boxes, with momentum ignored. Momentum builds and can be burned (then resets to +2). https://tedtschopp.github.io/Ironsworn-SRD/Ironsworn%20SRD.html (fan SRD). **Steal:** a reserve that grows and is *burned* all at once, the reverse of the pool's release.
- **Wildsea tracks** (Felix Isaacs). Tracks take marks ("/") and permanent burns ("X") that are hard to clear. https://www.wildwords-srd.com/srd-pages/tracks . **Steal:** two kinds of mark, a soft one that clears and a burned one that scars.
- **Mythic GME Chaos Factor** (Tana Pigeon). 1–9, starts at 5, ±1 per scene (out of control / in control); it raises Yes odds, makes random events (doubles at or under CF) more likely, and alters or interrupts scenes. Already in this repo: `docs/MYTHIC_GME.md`. **Steal:** a single dial that changes the *odds* of everything, readable at a glance.
- **13th Age escalation die** (Pelgrane). The inverse case: set to 1 at the start of round 2, +1 a round to +6, added to PC attacks; pauses if PCs stall, resets if the fighting stops. https://pelgranepress.com/nas/content/live/pelgranepress/wp-content/uploads/2013/10/13th-Age-Archmage-Engine-v4.0_CombatRules.pdf , https://pelgranepress.com/index.php/13th-sage-secret-origins-of-the-escalation-die . **Steal:** one big physical die turned face by face in the middle of the table; rising pressure can favour the players.

### Stress and pushing (tension the player carries)
- **ALIEN RPG stress dice and pushing** (Free League). Stress dice (yellow) join base dice (black); both succeed on 6, and a stress die's 1 (facehugger) triggers a stress response. Pushing: "This immediately increases your stress level … one step, meaning you add one stress die to your dice pool. Then re-roll all dice not showing [success]." "If you rolled one or more [facehuggers] on stress dice in the initial roll, you cannot push the roll." Only once. Primary (local): ALIEN Evolved core, ch. 3 (`05-3-skills-talents.md`); the dice are described in ch. 1. **Steal:** tension dice of their own colour that ride *into the player's roll*: you choose to grab more and feel them in your hand.
- **Mothership panic** (Tuesday Knight Games, 1e): roll the d20 Panic Die and try to roll over your Stress; at or under it, roll on the Panic Table. Made on a critical failure or when the Warden calls for it. Stress runs from 2 to 20. https://thealexandrian.net/creations/mothership/mothership-cheat-sheet-v1.pdf , https://en.wikipedia.org/wiki/Mothership_(role-playing_game) (secondary). **Steal:** the number you have built up *is* the target you must beat, so the same counter does two jobs.
- **Trophy Dark ruin and dark dice** (Jesse Ross). Risk roll: light dice (skill, Devil's Bargain) and dark dice (danger or voluntary risk). "if your highest die is a dark die and it is higher than your current Ruin, you mark 1 Ruin"; mark your last and you are lost; dark wins ties. https://keeper.farirpgs.com/resources/jesse-ross/trophy-srd/ . **Steal:** the player picks up extra dark dice as a visible gamble.
- **Call of Cthulhu / Delta Green sanity**: SAN drains and breaking points / bonds. Well known **[unverified]**: nothing fetched.
- **Dragonbane** (Free League): pushing a roll costs a condition. **[unverified]**
- **Dungeon Crawl Classics**: Luck burned as a resource **[unverified]**; weak fit.

### Physical tension objects (the strongest "feel" precedents)
- **Dread** (Epidiah Ravachol): a Jenga tower; risky actions are pulls; if the tower falls, that character dies (or is removed). https://en.wikipedia.org/wiki/Dread_(role-playing_game) , https://www.dreadcentral.com/reviews/473421/dread-review-towering-fun-for-horror-fans-2/ . **Steal:** precarity you can *see* and that wobbles, and the state carries over (the tower never resets).
- **Ten Candles** (Stephen Dewey): ten real candles; the pool is one d6 per lit candle; 1s leave the pool for the scene; no 6 means a candle goes out and the scene ends; with one candle left, a failure means death. Trait cards are physically burned. https://en.wikipedia.org/wiki/Ten_Candles . **Steal:** a loss you cannot undo, played as a ceremony (the pool shrinks with the light).

### Video and board games
- **Darkest Dungeon** (Red Hook): a torch meter that drains as you explore (lower light: stronger enemies, more stress, better loot) and a stress bar where 100 forces an affliction-or-virtue check. https://darkestdungeon.wiki.gg/wiki/Glossary , https://www.gamepressure.com/darkestdungeon/light-level-and-its-influence/z28424 . **Steal:** a meter that is a reward as well as a danger; the 100 check is a held-breath moment with its own screen (the "resolve is tested" splash).
- **Spirit Island fear**: Fear tokens move from a pool into "generated" until a threshold earns a Fear card; Terror Levels change the win condition. https://rules.dized.com/game/zuxKPAGpQWaqnMZgld8YBg/SOcTVJNmQ0yJFSJ1gThBOw/fear-and-terror . **Steal:** tokens visibly *moving* from one well to another, and a threshold that pays out a sealed card.
- **Arkham Horror 3e doom**: doom tokens pile onto map spaces; 3 in a space or 5 in a neighbourhood spawn an anomaly; the scenario doom track filling loses the game. https://www.fantasyflightgames.com/en/news/2018/9/28/the-whims-of-fate/ , https://www.fantasyflightgames.com/en/news/2018/11/1/the-end-is-here/ . **Steal:** local piles that spill over into a global track.
- **Pandemic** outbreaks and infection rate (cities pass a cube threshold and spill to neighbours; epidemics reshuffle the infection discard on top so known cities come back). https://en.wikipedia.org/wiki/Pandemic_(board_game) **[unverified, from memory]**. **Steal:** "you know what's coming back" dread, a known future.
- **Into the Breach** threat telegraphs and **Slay the Spire** enemy intents: the danger is shown *before* it resolves. **[unverified, general knowledge]**. **Steal:** show what a 1 would cost *now* (a preview of the next complication tier), not only the odds.
- **Gloomhaven / Frosthaven**: the attack modifier deck (a curse card shuffled in; draws thin the deck) **[unverified]**; weaker fit.

---

## Part 3. Existing Foundry VTT implementations (the bar to beat)

| Module | Link | What it does / looks like | Foundry | Weak spots |
|---|---|---|---|---|
| **Tension Pool** (SDoehren) | https://foundryvtt.com/packages/tension-pool , https://github.com/SDoehren/tension-pool | The original. Click the pool to add a die; it rolls when full. Pool shown in the chat sidebar (rewritten for v13 per changelog 0066); a custom "tension die" for Dice So Nice; options to empty after a non-full roll, to whisper results to the GM, a Simple Calendar "Tension Timer", a d100 or sum mode, a macro on complication, an API and hooks. https://raw.githubusercontent.com/SDoehren/tension-pool/master/Changelog.md | Package page: v11 verified, "4 years" old; repo changelog reaches 0067 (v13 work). README: "should be treated as unsupported". | Unsupported; the pool is a strip in the chat sidebar, not a presence on the table; the look is generic dice icons; no complication tables or ladders; no Time-Consuming/Reckless vocabulary; licence CC BY-NC-SA (can't borrow code). |
| **Tension Pool 2** (Sagar Chavan) | https://foundryvtt.com/packages/tension-pool-2 , https://github.com/sagarc03/tension-pool-2 | The successor. A draggable floating panel (expanded/compact), GM buttons Roll / Custom Roll / +/− / Bulk Add / Clear; players see dice icons (Skull/Square/Thunder themes) but cannot act. Chat says "Complication!" or "Safe... for now." Optional Dice So Nice dice with a "!" face. Pool size 1–20, die d4–d20, public or GM-only rolls, complication macros, sounds (Pixabay). Hooks `tensionPoolRolled`, `tensionPoolComplication`. MIT. | v13+, verified 13; v0.6.1, ~3.5 months old. Page: code "generated using Claude Code". | Panel UI with icon counters, not a container of dice; no Reckless versus Time-Consuming split (just roll or add); no complication content (only a macro hook); changing the die size needs a refresh; players are spectators; no Time Pool / calendar mode; nothing for the moment of a die landing beyond a sound. |
| **Dice Pools** (Handyfon) | https://foundryvtt.com/packages/dice-pools , https://github.com/Handyfon/dice-pools | Generic named pools (capacity, die type d2–d100, colour) shown *in the player list*. Left-click add, right-click spend, middle-click spill/roll. Uses the Tension Pool as its example. | v13+, verified 14 (v14.0). | Utility-grade: coloured counters in the player list, GM-only controls, no complication logic, a broken manifest link on the page. |
| **Daggerheart: Fear Tracker** (Mestre Digital / brunocalado) | https://foundryvtt.com/packages/daggerheart-fear-tracker , https://github.com/brunocalado/daggerheart-fear-tracker | Syncs the Daggerheart system's Fear. A horizontal slider of pips; active pips glow and "breathe"; the bar shakes on a gain; themes Stone / Stone Red / Custom; auto-hide after 10 s. | Verified 14 (v1.3.0, ~2 weeks old). | The best "juice" of the lot, but it is a meter: no dice, no roll, Daggerheart only. Auto-hide runs against Angry's "can't be closed or hidden". |
| Fear Tracker Plus / Cosmo's DH Tweaks / DH Stream Overlay | https://foundryvtt.com/packages/dh-feartrackerplus , https://foundryvtt.com/packages/cosmos-dh-tweaks , https://foundryvtt.com/packages/dh-stream-overlay | Reskins and position locks for the Fear bar; a stream overlay that shows Fear at the bottom of the screen. | v13–14 | The same meter paradigm. The overlay shows demand for a stream-visible tension object (matches our stream view). |
| **Black Flag Doom Panel** (Ghost00) | https://foundryvtt.com/packages/black-flag-doom-panel | Doom bank for ToV/Black Flag: buttons for nat-1 / nat-20 gains, preset spend costs, a player-facing "glass-style HUD" while Doom is active, sounds. | v13+, v1.0.2, ~9 months old. Gemini-assisted. | One system; a counter, not a container. |
| **Surge Dice** (BragginRites) | https://foundryvtt.com/packages/surge-dice | A shared Control/Chaos point pool seeded by a d10 at session start; spending one generates the other (Destiny-like). A window toggled with B. | v12+ (verified 12), ~1.5 years old. | Hidden by default; not maintained for v13/v14. |
| **Diminishing Pools** (Shourn) | https://foundryvtt.com/packages/diminishing-pools | Grimwild-style shrinking pools via `/addpool`, `/pools`. | v13+, one release, stale. | Chat-command UI. |
| **Global Progress Clocks** (Supe / CarlosFdez) | https://foundryvtt.com/packages/global-progress-clocks | Actor-less FitD/Lancer clocks and point trackers visible to all players; left/right click to tick. "Contains Zero AI." | v13+, verified 14 (v1.3.3). | Clocks only, GM-edit only. Good model for "always on screen, world-config storage". |
| Other clocks | https://foundryvtt.com/packages/clocks/ , https://foundryvtt.com/packages/clock-works , https://foundryvtt.com/packages/lancer-clocks | Tile/actor clocks, sidebar clocks. | various | Same. |

**The gap.** Nobody renders the pool as *a physical container with dice in it*: dice that drop in with weight, pile up, rattle when the GM's hand reaches for them, and pour out for the roll. Everything is icons, pips or chat lines. Nobody carries Angry's two verbs (Time-Consuming adds, Reckless rolls), his rule that a reckless roll puts the dice back, the empty-pool single die, Time Pool scales, or complication *content* (types, tiers, ladders). Nobody ties it to the calendar for real (only SDoehren's Simple Calendar timer). Our suite already has a time engine (`clocks-tracker`), Resource Trackers, the shared dice fork (`gluniverse-dice`), the stream view, and `diceSettled()`. Angry himself says VTTs can't do this ("VTT means core rules only").

---

## Part 4. Tactile feel notes (short)

- **The designer's own spec is sensory.** Transparent so the count reads at a glance; glass or metal so "everyone can hear a nice, clear sound whenever you toss a Tension Die". https://theangrygm.com/definitive-tension-pool/ . So the add *is* the feature: a clear, bright "clink" on every die, one at a time.
- **Surface sets the sound, and they must match.** "Felt and cloth mute the impact into dull, padded taps with no sharp clicks, while wood or plastic gives you a bright clatter"; a bright clatter over dice landing on felt "feels pasted on" because "the ear expects the texture to match the table." https://morphic.com/resources/sounds/dice-roll-sound-effects . Dice So Nice already models this: the setting "Table surface for sounds" with Felt / Wood table / Wood tray / Metal (primary (local): gluniverse-dice `module/lang/en.json` keys `DICESONICE.soundsSurface`, `SurfaceFelt`, `SurfaceWoodTable`, `SurfaceWoodTray`, `SurfaceMetal`). A metal or glass bowl is Angry's ask; give the pool its own container sound family, distinct from the table, and make the dice-on-dice collisions get denser as the pool fills.
- **Commercial dice SFX libraries** separate dice type, surface (felt, wood, cork, glass, metal, leather cup) and hand versus tumbler (https://rogue-waves.itch.io/cardanddice , https://epicstockmedia.com/product/dice-sfx-party/ , https://www.asoundeffect.com/game-audio-capturing-sounds-for-board-games-and-a-brand-new-sfx-library). Record or source "one die into a bowl that already holds N" as separate takes: the pile changes the timbre. (Design inference.) `earshot` on this machine can make and check those sounds.
- **Juice.** "Juice it or lose it" (Martin Jonasson & Petri Purho, Nordic Game Jam, May 2012) and Vlambeer's "The Art of Screenshake" (Jan Willem Nijman, 2013) built feel out of many small layered feedbacks: shake opposite the action, randomised secondary effects. https://gamedeveloper.com/design/vlambeer-co-founder-shares-advice-on-building-better-action-games , https://dev.to/dat_one_dev/the-art-of-screen-shake-33bi (secondary; dates **[unverified]** from talk pages). What carries over to a pool (design inference, not sourced): anticipation (the die hangs, a short hold), impact (a tiny container shake and settle, a hitstop of a few frames), permanence (the die *stays* and the pile visibly rises), escalation (each added die slightly heavier: a lower pitch, a longer settle, a container that sits lower), and a release (a pour, a tumble, then *silence* before the faces read).
- **The Fear Tracker's best ideas** (https://foundryvtt.com/packages/daggerheart-fear-tracker): active pips "breathe", and the bar shakes on a gain. Idle life plus impact on change. Do not copy auto-hide: Angry says the pool "can't be closed or hidden".
- **Reveal timing.** Hide the result until the dice land; our `core/dice-wait.mjs` `diceSettled(message)` exists for exactly this (repo CLAUDE.md). A complication that shows before Dice So Nice's dice stop kills the moment.
- **Hidden versus public.** Angry: hidden rolls make players assume the worst (https://theangrygm.com/tension-about-the-tension-pool). The pool count must always be public; whether the *roll* is public can be a setting, but the rattle should be heard either way.
