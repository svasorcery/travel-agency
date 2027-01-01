# Run the local Trips stack

For publication/expiry inspection and reproducible package preparation, see
[City data maintenance](data-maintenance.md). It does not activate a new release
or alter existing demo data.

This opt-in stack runs the ordinary Angular Trips UI, real Travel.Host, Keycloak,
PostgreSQL, Redis and NATS. It creates fictional users and separate protected data.
It does not enable a shared environment or call real travel suppliers or models.

## Start and sign in

Use Node 22+, .NET SDK 10 and Docker Compose v2 with a local Linux Docker daemon.
Run commands from the repository root. On Windows PowerShell use `npm.cmd` and
`npx.cmd` if execution policy blocks the `.ps1` shims. Allow room for dependencies,
published .NET binaries, the web build and six Docker images.

If Nx reports a socket path that is too long on Windows, set `NX_SOCKET_DIR` to a
short, dedicated directory owned by your user (for example `$env:NX_SOCKET_DIR =
'D:/tmp/trips-nx'` in PowerShell). Do not point it at a shared directory or the
entire temporary directory: Nx manages and removes its socket directory.

```sh
npm ci
npm run trips:local -- up
```

If the local Docker Engine 29+ has exhausted its default address pools, use
`npm run trips:local -- up --small-subnets` when creating a fresh demo. Docker chooses
two separate /24 networks. The ordinary Host, wall clock, ports and ownership checks
are the same. Resume an existing demo with plain `up`; it reads the saved network selection.

Open <http://127.0.0.1:4205/trips>. The login page uses Keycloak at
<http://127.0.0.1:8185>. Open the local file
`TestResults/trips-local-stack/demo/private/credentials.json` and use either
generated user's username and password. Each user has a separate private workspace.
Do not commit, attach or copy this file into CI logs.

Create a Moscow or Saint Petersburg trip, generate a candidate, review and adopt it, then edit the
calendar and press Save. Adoption changes the draft; Save persists it. Return to
the trip list and reopen the plan to read the saved version.

The normal demo uses the real date. The reviewed Moscow package expires on
**2026-11-17 at 03:55:13 UTC**. After expiry, generation becomes unavailable;
existing saved plans and manual editing remain available. Current access/hours/costs
and walking-time calibration are not established by this demonstration.

Saint Petersburg uses a separate 20-place/62-path outdoor package, valid until
**2026-11-24 at 04:08:52 UTC**. Museum interiors, courtyards, museum gardens and
Neva crossings are outside that slice. Kaliningrad remains available for manual
plans; walking proposals there are explicitly unsupported. Data readiness and
expiry are independent for each supported city. Adoption edits only the local
draft; Save remains a separate action. The source link shown belongs to the saved
city. No route promises opening hours, free admission, safe passage or total cost.

Ordinary `npm run test:trips-full-stack` runs Moscow, Saint Petersburg and
`flight-links` in that order on separate owned stacks. Each profile must pass
its browser checks and clean up its resources for the aggregate to pass.

CI also selects `compare-spb-december-2026` when the push or pull request
changes Trips, its fixtures, the browser runner, or shared application and build
inputs. Manual CI runs and unavailable Git comparison ranges select it as well.
Chromium verifies the pinned map v2, explicit save, and budget edits after
restarting Host, Keycloak and PostgreSQL. The December result gates the Trips
job and is included in `trips-full-stack-evidence`.

The optional local `hotel-links` profile runs in Testing and uses a fictional
confirmed Hotels order and a fictional return flight order. Run it from the repo
root with `node tools/trips/local-stack.mjs e2e --profile hotel-links`.
Chromium signs in through the owned loopback Keycloak, attaches both orders to a
Petersburg trip with a manually entered excursion, then reopens the trip after
restarting Host, Keycloak and PostgreSQL. It removes the hotel link and compares
the original order and protected plan afterwards. The owned stack blocks Hotels
supplier transport and exports only sanitized evidence before cleanup.
`node tools/trips/local-stack.mjs e2e` retains the legacy Moscow profile; add
`--profile saint-petersburg` for a focused diagnostic run. Moscow application time
stays `2026-10-24T12:00:00Z`; SPb uses `2026-10-27T12:00:00Z` and October28–30.
JWT/Keycloak/key validity use wall clock. The SPb run additionally persists a
historical Moscow manual plan through real M1 endpoints and compares both plans,
protected rows and key fingerprints after complete service restart. This proves
integration and preservation, not current source freshness or human route quality.

## Inspect the historical Saint Petersburg trip option

From an interactive terminal in the repository root, start the disposable Testing profile.

```sh
node tools/trips/local-stack.mjs e2e --profile spb-option --inspect
```

For local rules, choose **Разобрать по правилам** in a new plan. **Разобрать** sends the first phrase
to your own Trips Host. **Уточнить** sends each subsequent answer separately. Try «Из Москвы в Питер с 28 по 30 октября
2026 года, двое взрослых. Хочется посмотреть архитектуру, гулять в спокойном темпе».
Review the suggested fields, select the ones to transfer and confirm. Budget stays
editable in the form. **Подобрать вариант** requests one fictional option. On the
saved profile a separate **Сохранить поездку** saves the displayed card. The demo
uses the historical reference of 27 October 2026 and has zero model cost.

Open the printed loopback URL (port 4206) and sign in with either fictional user from
the printed local credentials file. Leave the plan title blank. In the new plan form
choose Moscow as the origin, Saint Petersburg as the destination, 28–30 October 2026,
two adults, RUB, architecture and relaxed pace. Leave the budget empty and choose
**Подобрать вариант**. The reference date shown before selection is 27 October 2026.
With catalogue A the outbound arrives at 09:00 and the first walk starts at 14:20.
Change the end date to 29 October to inspect a one-night stay with a supplier net
price. The Host, login and browser use wall time throughout.

Keep the terminal open during inspection. Press Enter or Ctrl+C to close the
session and remove its owned containers, private files and database. The separate
ordinary demo uses ports 4205/8185. If the terminal was forcibly killed, use
`node tools/trips/local-stack.mjs destroy --yes --state ABSOLUTE_STATE_JSON` with
the `state.json` in this inspection's printed state directory.

For automated acceptance run the same command without `--inspect`. It runs the
form against A and B on successive fresh stacks, checks the original Host responses
and visible cards, and exports sanitized receipts and card screenshots before cleanup.
The late arrival (20:00) leaves no first-day walk. The automated run also checks the
one-night net-only stay and a date pair without a matching room. On Docker Engine
29+ either command accepts `--small-subnets` for a local daemon with limited address pools.

## Save a Petersburg trip and return after a stop

The retained Petersburg Testing profile gives you a private workspace you can return
to tomorrow. Start it explicitly with `node tools/trips/local-stack.mjs up --profile saved-spb-option`.
On Docker Engine 29+ you can add `--small-subnets` to a fresh start. Open the printed
loopback URL on port 4207, sign in through port 8187 using the printed fictional
credentials file, and fill in 28–30 October 2026, Moscow → Saint Petersburg,
two adults, architecture and relaxed pace. Choose **Подобрать вариант**, then
**Сохранить поездку**. Catalogue B arrives at 20:00 and checks in at 21:30.
The selection's 15 minutes, authentication and the save timestamp use wall time.

```sh
node tools/trips/local-stack.mjs stop --profile saved-spb-option
node tools/trips/local-stack.mjs up --profile saved-spb-option --read-saved-only
node tools/trips/local-stack.mjs status --profile saved-spb-option
```

Sign in again and open the trip from the list. Historical mode keeps Trips enabled
and switches off walking generation, preview, selection issue and save. Stop and
plain `up --profile saved-spb-option` reuse the stopped Host's verified mode, stack ID,
database volume and protection keys. If an interrupted restart removed the Host
container, plain `up` reports that the previous mode is unknown. Stop any surviving
services with the profile's `stop` command, then use `--read-saved-only` to reopen
the history or `--with-saved-preview` to enable saving with catalogue B. Both choices
check the owned Compose files, original volume and keys, ownership labels, available
ports and the resumed Host's effective flags. To discard this particular workspace use
`node tools/trips/local-stack.mjs destroy --profile saved-spb-option --yes`.
To save more trips in catalogue B, stop the same workspace and run
`node tools/trips/local-stack.mjs up --profile saved-spb-option --with-saved-preview`.

For the automated acceptance run, use `node tools/trips/local-stack.mjs e2e --profile saved-spb-option --small-subnets`
while the retained profile's ports are free. It uses this same retained profile
with its own random project, data, keys and state directory. It forwards real saves
to Host while exercising a lost downstream response and an explicitly held database
commit, cold historical reading, catalogue A and an expired historical source.
It cleans up its own workspace on success or failure. Its receipts contain counts,
hashes and fictional trip facts. The existing `spb-option --inspect` remains disposable.

### Compare two Petersburg journeys and reopen the saved choice

Run this command in an interactive terminal from the repository root to try the
whole journey yourself.

```sh
node tools/trips/local-stack.mjs e2e --profile compare-spb-options --small-subnets --inspect
```

For the isolated hotel-rate example, append `--hotel-rate-demo` to that command.
Only interactive `compare-spb-options` accepts this flag. The launcher builds the
`trips-rate-demo` Angular entry with a fictional search and rates. Hotels remains
disabled. The five-minute viewing period starts when opening the example. It
does not represent live inventory or change the historical trip dates.

Use the saved 31 October–1 November 2026 RT5/H4 weekend for two adults.
In the walk comparison open «А если жить ближе?», the Moika cost panel and
«Сравнить тарифы с поездкой». Enter an assumed local check-in separately.
Rate A has a separate local payment, rate B has a cancellation penalty, and the
supplier-only control has no traveler price. Return to the manual estimate
before choosing a walk for the original hotel.

For a new `compare-spb-options` workspace on Docker Desktop's local Windows
named pipe, the launcher records `windowsComparison` in its owned state. It
allows up to 420 seconds for the initial PostgreSQL TCP check, including a
300-second health check start period. A slow read-only Docker probe can take
up to 60 seconds and can retry within the existing readiness window. The
Host and web UI must still be ready within 180 seconds. Only a cold Keycloak
can take up to 480 seconds for this Windows profile, provided the Host and UI
remain ready. Other profiles retain the 360-second cold login limit. A restart
still has 180 seconds. No application request is retried by this setup.

The Windows Host copies the published Petersburg v1 map into a 2 MiB tmpfs
on each start, compares it with the original and removes write permissions.
The application still validates the pinned map and uses its two-second
calculation limit. A mismatch fails startup. The launcher limits the Angular
build to two workers and loads Nx plugins in-process for this profile.
Existing workspaces retain their recorded layout.

Open the printed loopback URL and sign in with a fictional account from the
printed credentials file. Keep the terminal open while using the demo. Enter
or Ctrl+C closes it and removes this disposable workspace, including its plans.
Omit `--inspect` to run the automated Chromium test instead.

In this fictional October profile, choose **Разобрать по правилам** on a new plan.
Start with «Хочу в Питер на выходные». Answer «Москва», then click **Выбрать
выходные** for Saturday 31 October through Sunday 1 November 2026. You can also
type «С 31 октября 2026 по 1 ноября 2026». Try «Двое взрослых. Интересует
архитектура, гулять в спокойном темпе». Choose **Выбрать распознанные без
конфликтов**, **Подтвердить поля поездки** and **Сравнить варианты**.

For two adults the 09:00 arrival costs 24,000 RUB including one hotel night.
The 20:00 arrival costs 18,000 RUB. Both return at 18:00 on Sunday and allow
a morning walk. The earlier arrival also allows a Saturday walk. Choose a card
and press **Сохранить поездку** separately. Reopen it from **Сохранённые**.

Before saving, choose the morning card and use **Что изменить в поездке?**
Enter «Хочу дешевле, но сохрани прогулку в субботу» and press Enter. The evening
flight saves 6,000 RUB on flights and accommodation, but leaves no Saturday
walk. The morning card stays selected. Choose **Оставить исходный вариант**.

For the second example, explicitly remove the Saturday condition with **Снять
условие**. Enter «Хочу дешевле, но сохрани прогулку в воскресенье». The evening
option retains a Sunday walk and loses Saturday. Choose **Выбрать за 18 000 ₽**
to switch cards. Only **Сохранить поездку** saves the selected journey.

Typing a new request suspends selection and saving. Press plain Enter or
**Проверить** to check it. **Отменить ввод** restores the last decision.
Shift+Enter leaves the draft in place. Correct invalid estimates before
saving. An expired selection requires a new comparison.

The browser checks scheduled stops by weekday, not identical routes. It uses
only the current cards. Requests and walk conditions are temporary. Starting
a new comparison clears them. Meals and transfers remain separate estimates.

To keep specific places, choose the morning card and enter «Хочу дешевле, но
обязательно оставь Арку Главного штаба и Певческий мост». **Проверить** opens
the place choices locally. You can also use **Закрепить или исключить места**
and select a flight and hotel pair directly. The list comes from both cards.
Each place can be pinned, excluded or left to the planner. Click an active
choice again to clear it.

With the evening flight, pin Зелёный мост as a third place. Press **Пересобрать
прогулки**. Three places cannot fit the only available day at relaxed pace.
Switch Зелёный мост to **Исключить** and try again. Both required places now
fit on Sunday. The view shows both itineraries and the 6,000 RUB saving.
**Принять новую программу** chooses this schedule. **Вернуться к исходному
варианту** restores the earlier choice. Only **Сохранить поездку** writes a plan.
A previously required Saturday walk remains a conflict until explicitly released.

**Изменить условия** includes places from new proposals. For example, exclude
Зелёный мост on the morning flight. The new walk includes Аничков мост and
Малая Садовая. Pin the former and exclude the latter in the next edit. On
a narrow screen, check that each proposal starts with the focused comparison
heading and that a missed Saturday is visible.

After acceptance, try another edit. If it conflicts, **Вернуться к принятой
программе** restores the last accepted proposal and the chosen card’s
estimates. From there **Вернуться к исходному варианту** restores the original
comparison. No hidden calculation or save is sent. A missing or expired
save selection does not prevent explicit recalculation. A result without
a current selection is readable only. Expiring an older card leaves a fresh
proposal usable. Trips rejects a proposed walk before arrival or outside
the stay and transfer limits.

### Check a hotel event against the two flights

For the relaxed weekend above, choose the evening flight, enter «Оставь Арку
Главного штаба и Певческий мост», rebuild and accept. Use **Изменить условия**
and **Добавить событие в гостинице**. Leave the Sunday call at 10:00–10:30.
**Проверить оба варианта** shows a 10:50–11:34 walk with a modelled return
at 11:54, before checkout at noon. Flight and stay still cost 18,000 RUB.

Try changing the call to 10:30–11:30. You can also start from the comparison
and enter «В воскресенье с 10:30 до 11:30 у меня созвон из гостиницы. Хочу
оставить Арку Главного штаба и Певческий мост. Какой вариант мне подойдёт?».
Review the event before submitting. Only 30 minutes remain on either side
of the call, while the two hotel walks alone take 40 minutes. The morning
flight allows both places on Saturday for 24,000 RUB. If Sunday walking was
explicitly required, neither option fits. Return to the accepted programme
or edit the conditions. **Убрать событие** clears the time restriction.

Explicitly accept and save a compatible proposal to see the timed activity
in the personal calendar and the agreed programme in the saved option.

To remove the only condition, accept a different flight with a call but
without pins or exclusions. Select **Изменить условия**, **Убрать событие**
and **Показать вариант без события**. Check the original programme for
that same flight and confirm it separately. The displayed card and its
estimates are reused locally. Required walking days still apply.

Each feasible card lists every day with walks. Switching the card moves
focus to its comparison. A required Saturday lost to the evening flight
takes precedence over an unrelated Sunday call. For a weekday example
try blocking 10:00–18:00 on 29 October with no marked places. The evening
flight leaves that Thursday as the only walking day.

### Rebuild a privately saved Petersburg weekend

In the October comparison profile save the evening programme after pinning
Арка Главного штаба and Певческий мост, excluding Зелёный мост and setting
the Sunday hotel call to 10:00–10:30. Leave the walking day flexible. Add a
personal note to the calendar entry and save it. Reopen the trip from the list.

Choose **Пересобрать поездку**. The editor restores known decisions, the
latest saved call times, marked places and expense estimates. Earlier plans
may require confirming unknown decisions. Unsaved calendar edits must be
saved or cancelled first. Try the following with the same initial plan.

- Enter «Созвон перенесли на 10:30–11:30. Перестрой поездку, но сохрани Арку
  Главного штаба и Певческий мост.» Confirm the time and check the options.
  The evening flight cannot fit the walk. Show the morning programme to see
  Saturday 14:20–15:04 and the additional 6,000 RUB.
- Require the Sunday walk as well. Both options now conflict. Leave the plan
  unchanged or edit again.
- Move the call to 09:30–10:00. The evening flight can keep both places on
  Sunday at 10:20–11:04 for the original 18,000 RUB.

A separate confirmation is required to save a copy or update the same trip.
Updating adds a previous version to the private list and links to it from
the success message. Either action consumes one free slot. Ordinary manual
edits remain separate. The planner does not guess the location of notes or
the time needed to reach an arbitrary place.

### Move a saved walk around calendar meetings

Start with the saved morning option above, the two pinned places and the
Sunday 10:30–11:30 call. Add a Saturday 14:30–15:30 calendar block, save
and reopen. Choose **Пересобрать поездку**. Mark the entry under
**Какие записи проходят в гостинице?** and select **После 15:30**.
The same draft can be prepared locally by entering «В субботу с 14:30 до
15:30 у меня встреча в гостинице. Перенеси прогулку на попозже. Арку
Главного штаба и Певческий мост оставь. Воскресный созвон не трогай.»
This requires a single matching timed entry. Review the marks before
pressing **Проверить оба варианта**.

The walk moves from 14:20–15:04 to 15:50–16:34 with a return at 16:54.
Cancel and add a second Saturday meeting at 16:00–18:00. Save the calendar,
mark both meetings at the hotel and require the walk after 15:30 again.
Only 30 minutes remain for a round trip requiring 40 minutes of travel.
The evening flight misses the meeting. Neither result offers a save action.

On a phone, opening the saved editor or choosing **Изменить условия**
brings the start of the form into view. Add a Sunday walking requirement
to the first example to see why the call blocks Sunday. The review compares
a proposed call with the latest saved calendar, including explicit removal.
If a previously marked meeting moves, loses its time or is deleted, review
the old condition, choose any replacement and confirm before calculating.

The original 28–30 October offers remain available for weekday requests.
Those dates conflict with a weekend request. **Указать другие даты** keeps
the weekend condition and lets you choose the weekend example.

The local vocabulary is finite. Review any constraints shown, including
dates, party, budget caps and exclusions. Requirements the demo cannot verify
(such as no connections or limited walking) require an individual decision.
Enter money manually. A cap cannot guarantee the final price. Resetting the
review clears conditions and keeps fields already transferred to the form.

Chromium signs in to the local Keycloak, rejects an unsupported request, resets
and reviews the fictional brief in six turns (seven parses in total). It rejects the weekday conflict, chooses the weekend without withdrawing the condition, compares the morning and evening arrivals, then requests two explicit recalculations. The first conflicts with the daily limit. The second keeps the two required places and excludes the bridge. Chromium checks the original comparison response, the two distinct rebuild responses and the new selection used for saving. PostgreSQL must contain one plan, one encrypted snapshot and one receipt.

The launcher stops the services and starts them on the same volume and keys with parsing, preview, comparison and saving disabled. A fresh browser session sends one deliberately rejected comparison POST to verify both counters, then opens the saved plan from the personal list. The launcher checks the zero additional writes and comparisons during the read, the historical facts and the second owner's 404. The sanitized receipts in `TestResults/trips-local-stack/evidence` contain counts and stage outcomes. This profile uses loopback ports 4206 and 8186 and cleans up its own stack.

### Compare the observed December offers with map v2

The [Petersburg map v2 fixture](../../tests/fixtures/trips-december-testing/README.md)
is included in the repository. Run this profile separately from the October comparison
because both use loopback ports 4206 and 8186.

```sh
node tools/trips/local-stack.mjs e2e --profile compare-spb-december-2026 --small-subnets
```

The launcher checks the package manifest and all file digests before provisioning
the owned stack. Use `--package /absolute/directory/builds/first` to validate and run
an independently retained copy of the exact same package. Catalogue D uses the offers
observed on 2 December for two adults for 15–17 December. Chromium checks the
32,532 and 33,732 RUB subtotals, the v2 manifest link, the 14:53 morning
option's first stop and the hotel-walk allowances, and the explicitly selected
evening trip and its protected snapshot
after a full restart. The run uses the captured offer time for planning and the
real clock for login and selection expiry.

Before saving, the December test checks both flight options for a hotel
call on 17 December from 11:00 to 12:00. The evening programme finishes at
Anichkov Bridge at 10:36 and returns by 10:52. The test verifies focus after
switching to the programme, leaves the proposal and saves the original card
so the existing cold budget and history checks still run.

The December hotel walks use mapped distances between Nevsky Prospect 69
and each v2 outdoor stop, rounded up to 10 m from the November 29 snapshot.
The profile converts these distances at 45 m/min and reserves the appropriate
time in each direction. These are map estimates. The December profile does not
measure queueing, crossing waits, weather or temporary closures.

## Stop, resume and restart

```sh
npm run trips:local -- status
npm run trips:local -- restart
npm run trips:local -- stop
npm run trips:local -- up
```

`restart` stops Host, Keycloak and PostgreSQL, checks that their processes exited,
then starts them using the same database and protection keys. `stop` preserves data;
`up` resumes that state. Calling `up` on a running stack does not regenerate users or
keys or replace mounted application binaries. Stop before rebuilding changed source.

The state belongs to this checkout and Docker daemon. Commands refuse copied or
tampered state, remote Docker endpoints, foreign resource labels and occupied ports.
They do not stop whatever owns a conflicting port. The existing `localhost:4200`
demo can remain running alongside this stack.

Generated demo certificates and keys have a finite 90-day lifetime. Resuming an old
state does not silently renew keys. Keep the complete private directory with its
database while you need saved fictional plans. To intentionally discard this demo
and its plans/users/keys:

```sh
npm run trips:local -- destroy --yes
```

The next `up` provisions a fresh demo. Destruction only removes resources whose
state and Docker ownership match; it never performs a global Docker prune.

## Run the full browser acceptance test

```sh
npx playwright install chromium
npm run test:trips-stack
npm run test:trips-full-stack
```

Linux CI installs Chromium OS dependencies with `npx playwright install --with-deps chromium`.
On a local Docker Engine 29+ with limited address pools, run
`npm run test:trips-full-stack -- --small-subnets`. Each profile asks Docker to allocate
two free IPv4 /24 networks. The internal network, loopback ingress and owned cleanup
use the same topology as the ordinary run.
The browser test creates a fresh owned stack on ports **4206/8186**, independent of
the interactive demo. It uses real code+PKCE login and original Host responses;
authentication and response payloads are not replaced, and no password grant is used.

`test:trips-stack` checks strict Trips TypeScript, lifecycle/unit checks and synthetic
local HTTP/Chromium regressions. These fixtures test the response observer separately
from the real Host journey. Candidate observation briefly pauses only the exact
candidate response at Chromium's response stage, reads its original bounded JSON,
and continues it without changing status, headers or body. It avoids dependence on
an inspector resource that can disappear after renderer consumption/navigation.
The test performs one candidate POST, with no replay, automatic retry or fallback
to another response. Existing candidate, UI, no-write and restart assertions remain.

The scenario verifies creation, nine-stop generation/adoption without an implicit
database write, text/time/exact-money/order/day edits, explicit save and reopening.
It then stops and restarts Host/Keycloak/PostgreSQL, opens a fresh browser context,
logs in again and compares the full saved plan, protected row and key fingerprints.
It also checks foreign-owner refusals and a stale revision without changing the plan.

Only this E2E Host and browser use application time **2026-10-24T12:00:00Z**, with
trip dates 25–27 October. Keycloak and JWT signature/lifetime validation use the
real clock. The immutable source package and expiry checks are unchanged. This
makes the positive integration test reproducible after package expiry; it is not
a freshness or human route-quality assessment.

Fresh E2E resources are removed on success or failure. Test or cleanup failure
returns a nonzero result. Sanitized receipts and application screenshots are exported
under `TestResults/trips-local-stack/evidence/`; CI uploads only its JSON/PNG files.
Tokens, passwords, cookies, key files, browser traces and private state are excluded.
Do not upload the entire `TestResults` directory when reporting a failure.

## Implementation boundaries

A fresh E2E stack gives Host dependencies and the web page three minutes to become
ready. When both are ready on time, the initial Keycloak configuration build
and realm import have up to six minutes from the start of the same readiness
check. Success requires healthy Host dependencies and successful responses
from both web and OIDC discovery in the same check. A service restart uses
the ordinary three-minute budget.

The `flight-links` profile exercises the real Trips picker with two fictional owners. Run
`node tools/trips/local-stack.mjs e2e --profile flight-links` with permission to start and
delete the disposable stack. The existing schema helper checks the database ownership
marker and prepares Trips EF. Development Host initializers prepare Flights EF, Marten
and Wolverine during startup. After readiness the test seeds one held order per owner,
waits for projection and attaches each owner's order through the picker. In the June 13–15
Saint Petersburg calendar, the overnight KGD → LED leg appears above the 09:00 excursion
on June 13. The June 16 return appears after the last day. The browser checks both placements
again after restart. The second owner sees only their own order and gets 404 when trying to
attach the first owner's order. The test also verifies source cancellation and explicit unlink.
The receipt counts all four PATCH requests, including the refusal. The ordinary aggregate runs both city
profiles and this profile with independent owned resources and cleanup.

`local-stack.mjs` owns lifecycle and state validation. `images.json` pins image
digests. Caddy publishes loopback-only UI/identity ingress; the backend Docker
network is internal. Trips already uses Angular client rendering, so this profile
serves its compiled CSR output and proxies `/api` to Host.

The `Travel.Trips.LocalStack` console tool provisions fresh keys/fictional identities,
applies the existing Trips migration only after checking the owned database marker,
and emits bounded readiness/snapshot facts. It adds no product migration.
Its E2E entrypoint hosts the actual Program through WebApplicationFactory/Kestrel
and replaces application TimeProvider only. Interactive mode runs Travel.Host
directly. Production Host has no test-clock setting and no dependency on this tool.

The accepted contract is [trips-local-verification](../../openspec/specs/trips-local-verification/spec.md).
The design, 13 completed tasks and exact PR71/post-merge receipts are retained in
[the archived change](../../openspec/changes/archive/2026-10-24-trips-reproducible-local-e2e/archive-verification.md).
The original-response observation repair is accepted through PR77; its five tasks,
13 Chromium regressions, independent review and final PR/post-merge restart receipts
are retained in [the repair archive](../../openspec/changes/archive/2026-10-25-trips-e2e-original-response/archive-verification.md).
It preserves the existing contract and does not claim an upstream Chromium fix or
human route-quality acceptance.
Remaining human-quality and real-user conditions are in the
[Trips completion review](../../docs/architecture/trips-completion-review.md).
