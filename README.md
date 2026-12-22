# Mossbrook Valley

Arrive by ferry on a green coastal island. Pick a clearing for your tent, build a workbench and take a line down to the creek. A real day can pass in the garden while you're away. The name `hearthstead` still identifies the Rust package, development database and launcher.

## Play

Start the local game on Linux with `./scripts/play-local`. Open [Mossbrook Valley](http://127.0.0.1:8000) in a current browser with WebGL 2 and hardware acceleration. Ctrl+C in the launcher stops the game services. Your database stays on disk. See the [hosting guide](docker/README.md) for a separate Docker Compose installation.

On a phone, open the hosted HTTPS address and add Mossbrook Valley to your Home Screen. On iPhone, use **Share → Add to Home Screen** in Safari and enable **Open as Web App** if it appears. On Android, use **Install Mossbrook** or the browser's install menu. If you arrived by invitation, tap **Copy invitation** before switching to the cabin icon. You can still browse the island photos before installing.

Turn your phone sideways for two-handed play. Slide your left thumb to walk, drag your right thumb to turn and tap **Use** for the action shown above your farmer. Pinch near the middle to zoom. On an HTTP development network, you can play in the browser and choose **Full screen** on supported phones. The game needs a connection to save. Your island keeps growing while you are offline.

- **Island photos** lets you browse seven views from the game before starting the demo. Swipe, use the arrow keys or press LB and RB to turn the page. Press Esc or B to return to **Island photos** on the menu.
- **Play as guest** gives you 30 minutes to explore a pre-generated island. Demo progress expires. Visiting and moving in require an account.
- **Register** with a one-use account invitation. On a new installation with no operator, run `./target/debug/hearthstead valley:bootstrap` in a private terminal in the project directory after the first launch. Open the resulting link yourself to become the operator. Only the operator can issue signup links in **Settings → Account**. A fresh link is valid for seven days.
- **Log in** to open the world manager. You get three named island slots. Shared islands appear separately. Pick **New game**, set the island's clocks and make your character. You can change your look later in Settings. Use separate browser profiles to play two accounts side by side.
- To switch from your computer to a phone or back, open your island on the new screen. Choose **Keep playing there** to cancel, or **Play on this screen** to pause the old screen and load your latest save. A paused screen can use **Switch back here**. The game restores the latest safe outdoor position. If the previous screen has been disconnected for a minute you can resume directly.
- Refreshing outdoors restores your location and camera for that farmer and island. If you were sitting or lying down, you’ll return to the same seat if it’s still there and free. Otherwise you’ll stand on safe ground. Cabin interiors, Fern Glen and visits use their usual entrances.
- **Two-step login** is optional and recommended. Set it up under **Settings → Account** with a TOTP authenticator. Save your recovery codes offline. You do not need a Google account. Welcome mail, if enabled, is separate from sign-in. There is no email password reset.

## Your first evening

1. Step off the ferry. The island measures 112 × 96 tiles including its rivers, pond and coast. Open **Preview campsites** and pick any of the highlighted patches of level ground. Drag the pin or use the arrows, D-pad or left stick to adjust it one tile at a time. Choose **Walk there**, then interact at the spot to pitch your tent. Leave a clear entrance and at least 16 tiles between homes. Each household has a 10 × 9 yard, including room for the future cabin.
2. Gather one camp log for 12 wood. The guide suggests a spot for your workbench. Move the mouse to aim, turn with **R** and click once on a green outline to build. You can also nudge the outline with the arrows and confirm with **E**. On touch, tap a spot and then **Place**. Later, use **Move workbench** at the bench or **Build → Move a piece**. Moving it is free.
3. After the workbench, the guide offers a hint. Collapse it for quiet time or press **G** to open the **Field journal**. It starts with two ideas and shows up to three as you progress. You choose where to walk and what to try. When a goal lands, take a moment to enjoy it or dismiss the note.
4. Try a radish. Your first four in the valley take five minutes each, or four with watering. Cast at a swimming fish or look for berries in the meantime. Rowan trades at the striped stall every day from **9 AM to 5 PM Eastern**. Sell part of a stack or all of it while the cart is open. Two radishes sell for enough to buy a flowerpot. Rowan keeps flowerpots (12 coins), lanterns (18) and benches (24) alongside the rotating offers. Open **Bag → Items → Furniture** to place one.
5. Spend coins on seeds, saplings, plans and upgrades. Keep supplies in your tent chest when your bag fills up. A cabin takes 30 wood, 12 stone and 60 coins. You can use the tent and chest while it goes up. Later you can turn logs into lumber, build a barn and keep cattle. Milk is repeatable. A livestock sale is a separate confirmed choice.

The moon sign means Rowan has closed up. Check **Market hours** at the cart or in your bag for the next opening in your local time. Your catch and crops keep, and favors can wait. The shop clock is shared across islands. It follows daylight saving time and stays the same when you preview the sky or speed up construction. Set `HEARTHSTEAD_MARKET_TIMEZONE` in the local environment to change the default `America/New_York` time zone.

After your first catch, harvest or visit to Fern Glen, open **Field journal → Collection**. The album remembers species and best lengths, crops and keepsakes. A new valley farm earns 5 coins for its first harvest and 10 more for growing three different crops. Collect all four creek species for the riverside gazebo plan. Crop histories on older islands start with the next recorded harvest.

Before construction begins, interact at the tent and choose **Move tent**. Preview the new spot and choose **Move tent here**. Moving is free. The chest and its contents move with you. Workbenches, gardens and other builds stay where you left them. Existing named camps in the valley can move too. Older islands that start with a shipwreck retain their original clearings.

## Controls

| Action | Desktop | Touch | Standard gamepad |
| --- | --- | --- | --- |
| Walk or jog | WASD or arrows, hold Shift to jog, or click open ground | Tap or drag at lower left, stretch to jog | Tilt the left stick to walk, hold A or RT to jog |
| Climb a ledge | E at the prompt or Space | Tap Climb | X at the prompt |
| Sidestep while facing the same way | Hold X while moving | Hold Lock and drag at lower left with a second finger while using a tool or placing | Hold LT while moving |
| Interact | Face the prompt and press E or Enter | Double-tap or tap the prompt | X |
| Inspect | F | Hold | Press the left stick |
| Turn the view | Left drag, Q or T. Z changes the angle | Right-side swipe or twist | Right stick |
| Pan or zoom | Right drag to pan, wheel or + / − to zoom | Drag the center, pinch to zoom | Right stick up or down to zoom |
| Recenter | C or Home | Farmer | Press the right stick |
| Plant or till | Choose a seed or hoe, then double-click a spot. Or click once and press E or Enter | Double-tap the spot | Face the spot and press X |
| Undo | Undo button, Ctrl+Z or ⌘Z | Curved back arrow in the top bar | Use the on-screen Undo button |
| Place a piece | Aim with the mouse, R to turn, click to place. Arrows to nudge, E or Enter to confirm | Tap ground, rotate, confirm | D-pad, LB / RB, A |
| Chat | / opens chat, Enter sends | Chat bubble, Send | Use a keyboard to chat |
| Bag | I | Bag | Y |
| Map | M | Map icon | View |
| Back | Esc | Close | B |

With a seed or the hoe selected, both mouse modes give you a free pointer. The white ring follows the mouse. Click once to mark the spot in gold. Click elsewhere to change it or press **Esc** to clear it. Double-clicking the ground directly also works. Your farmer walks over and turns automatically. Use **Cancel** or **Ctrl+Z** on the way to stop before using a seed.

**Undo** steps back through your last 12 outdoor edits, newest first. Each expires after five minutes. You can undo planting, tilling, raised beds, building or placing furniture, and moving a piece or transplanting a crop. Seeds, materials and bag items go back where they came from. A spot that has since changed, a plant that ripened or a full bag can prevent undoing an edit. You can only undo your own work.

To tidy a patch, select **Gather** and face a fern, wildflowers or a tuft of grass. Use **Clear brush** to remove the whole clump for everyone on that island. This leaves planted crops, trees and other households' yards alone. Wild weeds and shrubs still give fiber. Tents and cabins keep their doorways clear automatically.

Neighbors walk their own routes. Walk up and press **E**, **X** on a controller, or **Use** on a phone. To find someone, choose **Explore → Around the valley**. New farmers start hearing about favors at level 2. Existing friendships stay available. A gold **!** marks a new favor and a green check means you have what they asked for. From a favor, **B** or **Esc** returns to the conversation. Press again to say goodbye. When you sit on a bench or rest in a hammock, neighbors give you room and the markers disappear.

In **Build** or **Workbench → Projects**, choose **Make** on furniture to put a finished piece in your bag. **Bag → Items → Furniture → Place** starts a preview. You can rotate it with **R** or use **Put away**. Placement uses one piece and costs nothing more. To store a piece you already built, choose **Put in bag** from its inspection card or **Build → Move a piece**, then transfer it to the chest. **Dismantle** returns the materials instead. Furnishings that came free with the island cannot be packed.

Approach a bench from any direction. Your farmer walks around to the front, so leave room by the seat. Benches and hammocks hold one farmer at a time. Friends can see you resting. The prompt to use that seat returns when you stand up or leave. If the connection drops, the seat becomes available again when your farmer fades from view.

The camera slides along with you and keeps its heading until you turn it. Up always moves up the screen. Set the height of the view under **Settings → Look → Camera angle**. Low obstacles are automatic as you walk. Jog toward a narrow gap to hop across if the far bank is clear. Take a bridge across wider water.

While exploring, walk up to an object and use the action shown above your head. A small ring marks the tile under your tool. When building outdoors, click a valid preview to place, move or unpack an item. Dragging the camera and clicking blocked ground leave your materials alone. Hold the sidestep control to carry the preview in whole tiles, then release it to keep the preview in place. Use **Esc** to stop building.

**Settings → Look → Graphics** starts on Auto. It tracks frame times and adjusts resolution, shadows and nearby foliage. Choose Quality for fuller branches, sharper shadows and raindrops in puddles, or Performance for a lighter scene. Weather affects ground, sky, water and light together. Use the walking camera at a low angle for a view of the horizon. On a clear day, look east at sunrise, north near midday or west toward sunset. Look north near midnight for the moon. Rain can obscure both.

Use **U** for an unobstructed view, **V** for visits, **H** for greetings and `/` for chat. Assign number keys under **Settings → Controls**.

## Fishing

Look for stones and fish below the surface. Water flows from Mossveil Falls into the creek. It runs faster through narrow passages, bends around rocks and slows at the banks and in Lilymere.

Watch the creek, pond or ocean for a passing fish. Choose **Aim fishing rod** at the bank, or double-tap the water on mobile. Your farmer stays put while you move the ring.

- Use the mouse or **WASD** to aim. Click the water or press **E** to cast. **Esc** cancels.
- Move the left stick or use the D-pad for small adjustments. **X** or **A** casts, and **B** cancels.
- On a phone, tap or drag the target, then tap **Cast line**.

A crossed ring means the cast is blocked or out of reach. Find open water and watch where the fish are swimming. The closest swimmer with a clear route to the float can approach it. Empty water stays quiet. Every catch matches a swimmer by species and length.

Watch for one to three small dips, then the big splash. On the plunge press **E**, **X** or **Reel in**. You get 3.2 seconds until your first catch and 2.3 seconds afterward. Missing lets the fish swim away. Choose **Done** or **Cast again**. If you walked away, **Put away line** clears an empty cast from anywhere.

Everyone sees the same population, even across reloads. You can watch a neighbor's rod, float and catch. A fish becomes available again after a miss or a cancelled cast. The catch card shows its length, record, current value at Rowan’s stall and your fishing progress. A catch leaves a gap for 12 real minutes, or 24 for golden koi and butterflyfish.

Your first quiet cast near an available fish teaches you to reel in. After that, common fish bite 82% of the time in quiet water, 62% when you cast a shadow over the float and 32% after a nearby jog or landing. Let the water settle for a few seconds or try the opposite bank. Keep space for the catch in your bag.

Each landed fish counts in your journal even after you sell it. Fishing levels 1 through 10 start at 0, 3, 8, 16, 28, 45, 68, 98, 140 and 200 catches. Rare fish start 27 percentage points below common fish. Each level after the first adds one point to the chance a golden koi or butterflyfish will bite. Rain adds six points and fishing at the creek mouth adds five for koi.

## Valley greens

Reach homestead level 4 by completing eight different goals. Choose **Workbench → Projects → Mini golf**. Set aside a 6 × 6 area, 36 wood, 14 stone, 12 fiber, 6 lumber and 165 coins. The course appears on the island map and takes 36 hours to finish on normal construction speed, or 9 hours at 4×.

Use the prompt by the course to play. Try a bank shot at Pebble Bend and go through the arch at Windmill Run. Play all three holes to record a personal best. Residents each keep their own scores. Visitors can play for fun without changing anyone’s record.

| Control | Aim | Strength | Putt or continue | Leave |
| --- | --- | --- | --- | --- |
| Keyboard | Left / right | Up / down | Space or E | Esc |
| Mouse or touch | Drag back on the green | Pull farther | Release, or use the Putt button | Close |
| Standard controller | Left stick or D-pad sideways | Left stick or D-pad up / down | A | B |

## A walk in Fern Glen

Follow the stepping stones into the woods on the north shore. **Explore → Walk to Fern Trail** takes you to the trailhead. Keep walking north through the trees or choose **Follow Fern Trail**. Walking through the opening also works with a thumbstick. Look for its footbridge, cascade and four keepsakes. Use **I**, **Y** on a controller or **Journal** to see what you found. Choose **Show clues** for a nudge.

At the footbridge, follow the creek west to see the spring spill over the ledge. Walk east to find where the water disappears under a stone arch. When you look back from the banks, the rocks nearest the camera clear out of the way.

A forage bundle appears in one of twelve places each day. The journal shows when a new one will appear. Each keepsake teaches a musical mark. Once you've found all four, play them on the listening stones to earn a building plan. You can listen, undo and try again as often as you like.

**Watch** offers four views of the woods. Walk out along the trail or choose **Return** to head back to the coast. Friends see your character pause at the trailhead while you explore. You can hike from your home island, including in the guest demo.

## Real time on your island

When you create an island, pick 1× or 4× separately for construction, crops and trees, and animal production. These rates stay fixed and apply to all residents. The sky follows your local clock. Previewing another hour in Settings changes the light and sound. The clock labels the preview until you choose **Use local time**. It leaves production, demo duration and movement alone.

| Activity | Normal | 4× |
| --- | ---: | ---: |
| Chicken coop (2 × 2) | 4 hours | 1 hour |
| Greenhouse or lumber yard (3 × 2) | 6 hours | 1 hour 30 min |
| Cabin (5 × 4) | 20 hours | 5 hours |
| Barn (6 × 5) | 30 hours | 7 hours 30 min |
| Mini golf (6 × 6) | 36 hours | 9 hours |
| Animal produce | 24 hours | 6 hours |

Construction takes one hour per tile at normal speed. The builder sees a progress bar and the time left over the site. Residents and visitors can watch the cabin frame rise in three stages. The finished cabin replaces the tent. Walk to the porch steps, face the door and choose **Go inside**. Use **Outside** to return to the steps.

Inside the cabin, choose **Decorate → My pieces**. Select a stored piece, or select a piece in the room and choose **Move**. Point to free floor space and click once to set it down. Use **Place** on touch. New furniture still requires **Buy & place**.

### Gardens

After your first workbench, open **Build** or **Workbench → Projects** and choose a raised bed. Drag across the area or choose two opposite corners. Check the footprint and material cost, then click inside the outline, press **E** or tap **Place**. Each new tile needs 4 wood and 2 fiber. Existing raised tiles in the rectangle are free. You can also inspect your planted soil and choose **Upgrade**. The plants keep their growth, watering and harvest times. Gather wild weeds and clear rocks or timber first. Decorative grass and flowers clear automatically.

**First sprout** counts the first four radishes planted per valley homestead. Other seeds don't use a spot. The boost uses real minutes at either crop speed. Harvesting, transplanting, visiting and reloading never refill it. Existing valley farms that have yet to harvest get credit for up to four radishes already in the ground. The upgrade can only bring their harvest closer.

The mini map shows your gardens, home, ferry and current position. You can walk through a bed to reach the middle. Each tile holds its own crop. These times assume 1× growth without watering. Divide by four for a 4× island.

| Crop | First harvest | Next harvest | Yield |
| --- | ---: | ---: | ---: |
| Radish | 12 hours | Replant | 2 |
| Basil | 18 hours | Replant | 3 |
| Lettuce | 24 hours | Replant | 2 |
| Lavender | 24 hours | Replant | 3 |
| Spinach | 2 days | Replant | 3 |
| Turnip | 2 days | Replant | 2 |
| Potato, carrot, sunflower | 3 days | Replant | 3 |
| Strawberry, tomato | 4 days | 2 days | 4 |
| Pepper | 5 days | 2 days | 4 |
| Pumpkin | 5 days | 2 days | 2 |
| Blueberry | 7 days | 3 days | 6 |
| Apple tree | 10 days | 3 days | 5 |

Water once per growth cycle. Rain counts even while you're away. A neighbor can help once too. At normal speed a carrot takes 72 hours, 60 with watering or rain, and 54 with both watering and a neighbor's help. Plants never wither. **Transplant** preserves the original harvest date. **Lift plant** lets you reclaim an established perennial and its space.

### Animals and farm help

Choose an animal's name under **Animals → At home** to find it. If a roof or tree blocks the view, the camera looks around it. Press **C** or tap **Farmer** to return to your previous heading. Start walking to keep the new heading.

Collect the flock's eggs at the coop. Missed drops accumulate. A dog and a cat can share your cabin. Each can follow you or roam.

Once your barn is ready, you can adopt cows for milk. **Animals → Livestock buyer** lets you review a separate offer for each cow after collecting any waiting milk. **Keep** cancels the offer. Confirming a sale for meat permanently removes that cow and frees a stall.

Open **Bag → Journal** for island progress. Levels 2 through 5 take 2, 5, 8 and 11 different completed goals. With a cabin and level 3 you can hire Kit for 95 coins. Choose collection and watering independently. Watering applies to new crops and trees after five minutes. Collection puts available produce in your bag or chest. Kit leaves harvesting, selling, building and spending to you.

## Visitors and residents

Open **Visit → My island**. New islands start private. **By code** admits visitors with your current link or code. **Public** adds the island to the directory. Changing access ends active visits. Resident homes stay put.

- A visitor can walk around, water, pet animals, send a wave, heart or clap and leave a guestbook note of up to 200 characters. Read notes at the mailbox or from the visits panel.
- After pitching your tent, use **Residents** to invite up to five other players. A move-in link is separate from a visit or signup link. Residents can choose and move their own tents on open land while the founder is offline. The island checks the ground again at confirmation, so two households cannot claim the same spot. Everyone sees changes to the same island. Bags, chests, coins, gardens, animals and buildings have individual owners.
- Anyone on the island can take gifts from the **Donation bin**, including visitors. Only intentional donations transfer between islands. Island speeds can differ.
- Moving out frees the homesite and keeps possessions packed on that island. Shared donations remain available.

### Player chat

Sign in and open the **Chat** bubble or press `/`. Pick a conversation, type up to 280 characters and press **Enter** or tap **Send**. A badge on the bubble counts new messages and friend requests.

- **Island** reaches the people playing on the island you're on, including residents and visitors. If you visit a friend, you chat with everyone on their island. Nobody on another island receives it, and players who arrive later can't read earlier messages.
- **Individual** is a private conversation with one player here or an online friend on any island. To stay in touch, choose **Add friend** beside a player's name. You can also exchange friend codes under **Individual → Add friend**. The other person accepts the request. A friend code grants no access to an account or an island.
- **Group → New group** lets you name a conversation and choose friends or people here. Only members can read or write in the group. The creator can add or remove people and end the group. Other members can leave. Groups hold up to 16 players including the creator. New members see messages from the time they join.

Chat is live. Only players online when you send a message receive it. Friends and group memberships stay on your account. On the same play screen you can take conversations with friends and groups between islands. Island messages and private messages exchanged before becoming friends stay with that visit. Chat shows up to 100 messages across conversations from the past 30 minutes. Leave a **guestbook note** if the owner is away.

## Automatic game updates

When a new release is available, open browsers and installed web apps show **Fetching new update…**. The bar tracks completed game files and a final version check. The game reopens automatically. If the download is interrupted, it retries when the connection returns.

The game checks about every 25 seconds while visible and again when you come back. It waits for saves, an unsent chat draft and sensitive account steps. Finish those steps or close the form to let the update proceed. A game already open from before automatic updates were added needs one manual refresh or a full close and reopen.

## Local setup and saved games

Mossbrook Valley uses Laravel for Rust 0.4, PostgreSQL, Inertia, React, TypeScript, React Three Fiber, drei and Tailwind. The Linux launcher was tested with Rust 1.100, Node.js 24.22 and rootless Podman. The app was scaffolded with `laravel new hearthstead --rust`. You can run this checkout without the Laravel CLI.

### Requirements

- Cargo and Rust 1.99 or newer with the normal Linux compiler toolchain
- Node.js 22.18+ in the 22 series, 24.11+ in the 24 series, or 26+, with npm
- Bash 5.1+, `setsid`, `flock`, `ss`, OpenSSL, GNU coreutils, `grep` and `awk`
- Rootless Podman or access to an existing loopback PostgreSQL database

The first run downloads missing dependencies, compiles the Rust server, builds the browser assets, generates a private `.env` with random credentials, and applies forward migrations. Let the build finish before opening the page. Each launch starts four services together. The web server uses `127.0.0.1:8000`, Reverb defaults to `127.0.0.1:8514`, and the worker and scheduler handle elapsed time. Ctrl+C stops those four. The database stays available and keeps your data. You can stop it separately with `podman stop hearthstead-postgres`. The next launch starts it again.

The default setup uses a container named `hearthstead-postgres`, a persistent volume named `hearthstead-db`, and PostgreSQL 17 on `127.0.0.1:55482`. Keep the volume and the private `.env` file. Keep the application key with the database backups. Encrypted sessions and authenticator enrollments depend on it.

The launcher leaves any existing `.env` intact. On a **fresh** install with no `.env`, you can provide a local PostgreSQL `DATABASE_URL` in the environment for a dedicated empty database. This opts out of the managed container. Only use that variable on first launch, then unset it. To select different ports, give the launcher e.g. `APP_URL=http://127.0.0.1:8010` and `REVERB_PORT=8520`. For another managed install choose unused values for `HEARTHSTEAD_DB_CONTAINER`, `HEARTHSTEAD_DB_VOLUME` and `HEARTHSTEAD_DB_PORT` at first launch. Use separate browser profiles to keep cookies apart. Browsers share cookies across ports on one host.

### Welcome email on a local installation

Registration and sign-in work with delivery turned off. To send a welcome email on registration, set `RESEND_API_KEY` and `RESEND_EMAIL` in the private `.env` and use a verified sender. Keep one line per setting. Laravel Rust 0.4 reads the first assignment, so an empty line such as `RESEND_API_KEY=` above the filled one disables delivery. A value exported by the launcher takes precedence.

Set `HEARTHSTEAD_MAIL=false` for offline testing. After changing mail settings, restart the launcher so both the web server and the queue worker load the same configuration. The [Docker installation has separate mail settings](docker/README.md#first-account-and-email).

### Troubleshooting

- **3D graphics are unavailable**. For a graphics reset during play, the game first gives the browser four seconds to restore the scene. If necessary it tries one new canvas without antialiasing. Auto uses light graphics for that canvas. If WebGL 2 remains unavailable, the game pauses its sound and offers **Try graphics again**. This reopens the scene in the same tab. If the problem persists, quit the browser completely, check that graphics acceleration is enabled and reopen the game. In Chrome, check the WebGL status on `chrome://gpu`.
- **A game file couldn’t download**. Check the connection to the game server and choose **Reload game**. This message means the page failed to load part of the game.
- **Port busy**. Check for an existing game in a terminal or go to [the health endpoint](http://127.0.0.1:8000/up). Stop the existing launcher with Ctrl+C before starting a new one in this directory.
- **Existing database or volume**. Restore the original private `.env` for this installation. A fresh set of credentials cannot recover that save.
- **Build failed**. Run `cargo build --locked` or `npm run build` directly to see the compiler output. Use `npm ci` for missing dependencies. Keep logs private. If Vite is running, stop it before switching to `./scripts/play-local`.
- **Unexpected empty farm**. Check the original address and browser profile. A private window, a different hostname or deleted cookies can start another guest farm. If you added an account, use Settings to sign back in.

### Make a private backup

With the default container running, this writes a uniquely named, private PostgreSQL archive outside the repository. The archive includes account data, sessions, invitations and guestbook messages, so keep it private along with a separate copy of `.env`.

```bash
(
    set -eu
    umask 077
    saves="${XDG_STATE_HOME:-$HOME/.local/state}/hearthstead"
    mkdir -p "$saves"
    save=$(mktemp "$saves/$(date +%Y-%m-%d)-XXXXXX.dump")
    podman exec hearthstead-postgres pg_dump --username=hearthstead \
        --dbname=hearthstead --format=custom --no-owner --no-acl > "$save"
    podman exec -i hearthstead-postgres pg_restore --exit-on-error \
        --no-owner --no-acl --file=/dev/null < "$save"
    printf 'Verified archive at %s\n' "$save"
)
```

The last check decodes the archive. Keep a separate copy off the machine if you need protection against a disk failure.

#### Try restoring a copy

Start the default PostgreSQL container. From the same shell, replace the example path below with the archive you just made. The subshell stops if the new database name is already in use. Your existing save stays in the original database.

```bash
(
    set -eu
    archive='/path/to/the/verified.dump'
    test -s "$archive"
    restored="hearthstead_restore_$(date +%Y%m%d_%H%M%S)"
    podman exec hearthstead-postgres createdb --username=hearthstead "$restored"
    podman exec -i hearthstead-postgres pg_restore --exit-on-error --single-transaction \
        --username=hearthstead --dbname="$restored" --no-owner --no-acl < "$archive"
    printf 'Restored a separate database named %s\n' "$restored"
)
```

To play that copy, use a separate checkout with a private copy of the saved `.env`. In the copy only, change the database name at the end of `DATABASE_URL` to the restored name, remove the three `HEARTHSTEAD_DB_CONTAINER`, `HEARTHSTEAD_DB_VOLUME` and `HEARTHSTEAD_DB_PORT` lines, and add `HEARTHSTEAD_DB_MANAGED=false`. Keep the original app key. Stop the first launcher before playing the restored copy on the same ports. If you have an account, sign in from another browser profile for this check. Keep the original database and archive until you've verified your farm.

## How progress persists

The Laravel application serves an Inertia page. The welcome page, photo album and login share a lightweight menu. The 3D renderer loads when a character preview, an arrival scene or a playable island needs it. Same-origin JSON requests use session authentication and CSRF tokens. The server checks the active player, island, role and object ownership. Authorized Reverb channels carry live poses, emotes and change notifications. A returning client refreshes from the server.

PostgreSQL stores the planted and ready times, the next production time for each farm animal, and the scheduled watering time for Kit. Every minute the Laravel scheduler enqueues `AdvanceHomesteads` on the `homesteads` database queue. The worker selects due farms in batches. Requests to a farm also advance it, so closing the laptop does not interrupt elapsed time. Both paths lock the farm before applying changes. Crop deadlines, uncollected produce, a fishing line and unfinished favors all survive restarts.

The server updates weather by 20-minute time slots. The market changes every six hours. The daily supply bundle and favor rewards use UTC dates. Animal cycles use the island’s production rate. Lighting, sound and local date displays follow the browser’s clock.

### Source guide

| Area | Files |
| --- | --- |
| App, authentication and routes | [src/app.rs](src/app.rs), [web routes](src/routes/web.rs), [channel rules](src/routes/channels.rs) |
| Domain actions, prices and growth | [src/actions](src/actions), [crop catalog](src/actions/growth.rs), [crafting](src/actions/crafting.rs), [merchant](src/actions/merchant.rs) |
| PostgreSQL state and queued work | [models](src/models), [migrations](database/migrations), [jobs](src/jobs/mod.rs) |
| 3D world, camera and art | [scene](resources/js/game/scene), [terrain](resources/js/game/world/terrain.ts), [icons](public/art) |
| Player actions, requests and panels | [state](resources/js/game/state), [API](resources/js/game/api), [HUD](resources/js/game/hud) |
| Player chat | [Delivery and membership](src/actions/chat.rs), [chat state](resources/js/game/state/chat.ts), [chat panel](resources/js/game/hud/panels/Messages.tsx), [browser tests](tests/browser/social.spec.ts) |
| Automatic updates | [Release identity](src/game_release.rs), [update checks](resources/js/game/state/updates.ts), [progress dialog](resources/js/game/hud/GameUpdate.tsx), [browser tests](tests/browser/updates.spec.ts) |
| Integration and clock tests | [tests](tests), [Laravel test setup](src/testing.rs) |

### Checks

```bash
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
npm run types:check
npm run check
npm test
npm run build
```

Install Rust’s rustfmt and Clippy components to run the first two checks. Laravel’s database test harness creates isolated PostgreSQL copies for parallel tests. The test role needs permission to create databases. The HTTP integration tests use the controllable Laravel clock. They can cover an entire growing season without changing the host’s system time.

For the disposable container and browser playtest, run `scripts/check-compose` with a local Docker engine and Chrome. The test uses unique temporary credentials and a loopback port, boots a new database, checks mouse and touch building, guests, residents, three-player chat and browser updates, tests a restore and removes its own temporary stack.

The [graphics checks](tests/browser/graphics.spec.ts) simulate unavailable and lost WebGL contexts, starting without antialiasing and a failed game download. The [cabin tests](resources/js/game/scene/models/cabin.test.ts) measure the actual space above the deck on all three upgrades. The [Glen tests](resources/js/game/scene/GlenFalls.test.ts) check the walkable banks, fall profile, downstream bed and camera sightline.

### Check the real scheduler

The `scripts/check-scheduler` smoke test runs the debug binary on its usual thread stack. It checks that `schedule:run` sends one job to the `homesteads` database queue and that the worker finishes with zero pending or failed jobs. A small optimization in `Cargo.toml` keeps the scheduler within that stack. The launcher gives the scheduler a stable executable path for the session, so a Rust rebuild elsewhere in the checkout cannot interrupt it.

Create a **separate, empty** local PostgreSQL test database. With no workers running for that test database, pass its URL in `TEST_DATABASE_URL`. The following command reads the URL without displaying or recording it in the command history.

```bash
(
    read -r -s -p "URL of empty test database " TEST_DATABASE_URL
    printf '\n'
    export TEST_DATABASE_URL
    ./scripts/check-scheduler
)
```

The command applies the game migrations to that database. It leaves the schema in place. Keep the ordinary game and this check on separate databases.

## Credits

Mossbrook Valley combines original procedural Three.js artwork with Kenney’s CC0 [Food](public/kenney/Food/License.txt), [Survival](public/kenney/Survival/License.txt), [Animated Characters, Pirate and Platformer](public/kenney/Valley), [Mini Characters](public/kenney/Mini/License.txt) and [Minigolf](public/kenney/Golf/License.txt) assets. The illustrated inventory and tool icons are original generated artwork. Web Audio synthesizes ambience, music and effects. The game serves Fredoka and Nunito locally.
