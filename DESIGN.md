---
version: obsidian-v2
name: "Komi Anime"
description: "A Russian-language anime catalogue with monochrome controls and cinematic, artwork-led discovery."
colors:
  primary: "#FFFFFF"
  background: "#09090D"
  surface: "#18181F"
  active: "#242424"
  segment: "#242424"
  muted: "#B5B5BF"
typography:
  display:
    fontFamily: "Inter, Manrope, sans-serif"
  controls:
    fontFamily: "Manrope, Inter, sans-serif"
  body:
    fontFamily: "Inter, sans-serif"
rounded:
  hero: "0px"
  card: "16px"
  pill: "999px"
spacing:
  catalog-gap: "16px"
  rail-width: "72px"
components:
  hero: {}
  button: {}
  continue-card: {}
---

# Komi Anime

## Obsidian V2

Current shell uses a horizontal masthead and a five-link mobile dock.
Tokens and base live in komi-theme.css. Layout aliases in komi-mobile.css
and komi-journey.css inherit these tokens. Components follow UI-AUDIT.md.
Page geometry belongs to each route. States stay beside components.
Utilities include komi-a11y-text and reduced motion. Keep legacy rules
unlayered during migration. Existing komi-glass important rules win over
unlayered important declarations, including late feature styles. Avoid a
global layer reorder. Dock z=2 is local to the masthead, open native modal
dialogs occupy the browser top layer. Hide the dock during watch and search.

## Historical notes
### Comfort refinement, 26 November 2026

This revision supersedes the earlier all-pill guidance for discovery
and catalogue; the compact icon-only desktop navigation is retained. The brief is a comfortable monochrome anime library. References:
Senku's image-led discovery, AnimeOn's explicit catalogue controls and Yanima's
direct watch actions; do not copy their colour accents or upsells.

Palette: canvas #090909, surface #161616, selected/recessed #242424, secondary
text #A3A3A3, reading text #F5F5F5, white actions. komi-pill-system.css remains
the runtime token owner; komi-icon-rail.css maps rail aliases. Personal cosmetics
and original anime artwork retain their colours. Legacy feature palettes remain
upstream cascade inputs. Manrope 700 carries headings; Inter 400–500 carries copy;
controls use Manrope 600. Existing font delivery is retained. Hero actions and
shelf links use 10px corners, selected categories retain pills, carousel controls
remain circles. Selected pills no longer glow.

Plan comparison: another decorative catalogue banner would repeat the home hero
and delay browsing. Choose the working-library composition with actual posters
visible sooner and one compact scrolling row of genres. All copy is left aligned.

    Desktop (768px+)               Phone
    K icon    | Global search      Search / More
    Home icon | Title / tools      Catalogue title / Filters
    Catalog   | Title search       Title search / feedback
    Partners  | Categories         Categories
    Shop      | Genres             Two-column poster grid
    Party     | Poster grid
    Account   |                    Bottom navigation
    *Existing authenticated visibility remains authoritative.

Desktop navigation is a stable 72px icon rail at 768px and above; labels appear on hover and keyboard focus. Below 768px the labelled mobile dock remains. On desktop, catalogue order is heading, search and feedback, categories, compact genres and advanced filters. On phones, the filter sheet sits beside the heading and contains genre, year, type and sort controls.
Home keeps one cinematic image, quieter controls and inset recommendation shelves.

Review against the brief: actual anime artwork is the signature. No new tagline,
artificial statistics, decorative numbering, font download or independently loaded
theme. Extend maintained stylesheet owners; preserve IDs, events, routes and state.
Verify 320/390px, tablet/wide navigation, long titles, open filters, empty/reset,
keyboard access, guest login and watch entry before releasing.

## Overview

Komi Anime is a Russian-language anime catalogue and viewing application. Discovery should feel like browsing a cinema programme: a readable title on the left, clear anime artwork on the right, then compact shelves and familiar controls. The requested reference is the composition of `senku.one`; Komi's own monochrome controls, routing and personal lists remain its product identity.

The home page is a storefront for choosing what to watch; the catalogue owns the full grid and precise search filters. A guest sees the hero, recommendations, genres, confirmed recent episodes and upcoming dates. A viewer with unfinished progress sees one compact continue-watching rail immediately after the hero. Empty history creates no section and no sign-in prompt. Text, controls and badges use white and neutral greys. Artwork keeps its original colours. Avoid coloured UI accents, a blurred portrait stretched across the viewport, or motion that interferes with choosing a title. Russian interface copy and Cyrillic-capable font fallbacks are required; anime subject matter does not imply a Japanese UI locale or target market.

## Colors

The current approved interface uses `#09090B` for the hero and navigation, `#16161A` for matte controls, `#1C1C21` for the active rail surface, and `#FFFFFF` for primary actions, ratings and progress. Recessed segments use `#242429`; inactive control labels use `#8E8E93`. The artwork remains bright to the right, with dark gradients concentrated behind text and at the bottom.

This file mirrors the established runtime token system; it does not generate CSS. `komi-pill-system.css` owns `--komi-pill-*`, `komi-icon-rail.css` owns `--rail-*`, and `button-animations.css` owns motion aliases. `komi-black-white.css` overrides the older red media-hub palette inside the production bundle; its retained shell values are `#090909`, `#151515` and white-grey text. The current feature layers deliberately use the more specific colours above. Old red declarations in earlier sources are legacy cascade inputs, not a direction to restore.

## Typography

Inter carries body copy and hero titles; Manrope/Inter at weight 700–800 carries pill controls. The hero title uses weight 800 and a two-line clamp. Descriptions use a 1.5 line height, up to three lines on desktop and two on narrow phones. Numeric slide counters use tabular figures. Continue-watching titles allow two complete lines with bottom padding so Cyrillic descenders remain visible; the full title stays in the card's accessible name.

## Layout

The desktop navigation rail is 72px and becomes the existing mobile bottom navigation below 768px. The hero spans its content area without a frame or rounded outer edge. Desktop height is `clamp(500px, 68vh, 660px)`; mobile height is `clamp(430px, 62svh, 470px)`, shared by the boot, static and hydrated surfaces. Title and description rows reserve their space to prevent a late artwork or metadata response from shifting the next shelf. Search keeps its established overlay position; continue-watching appears below the hero instead of adding another overlay.

Hero counter, dots and arrows sit together on larger screens. At widths up to 640px, counter and playback controls occupy the first row and slide dots occupy a second row. Dots retain at least 24px-wide targets, and arrow/pause controls are 44px square. Extra bottom space keeps these controls clear of the two hero actions: a white «Смотреть» link and a secondary «В список» button. Missing descriptions remain empty, with no «Аниме» filler.

Catalogue gutters and cards retain the existing 16px geometry. Storefront recommendations use vertical 2:3 posters, a single rating overlay, a two-line title and a quiet year/format/episode-count row. The full catalogue shares this poster, badge and typography on both direct HTML and hydrated/filter results, but keeps its responsive grid instead of a horizontal rail. Catalogue-only watch and quick-list actions sit over the poster on hover, focus or touch; they are separate from the native details link. The label «Рекомендуем» and subtitle disclose Shikimori score and freshness as the selection principle. Continue-watching uses a separate 16:9 preview, title, season, episode, timecode and a thin white progress bar. Mobile cards are at most 310px or 82vw so a complete card and the next card's edge remain visible. Each rail owns its horizontal scrolling; the document keeps natural vertical scrolling.

Recent/upcoming episodes are compact horizontal rows with a small 2:3 thumbnail, title, episode and date. Both rails are omitted when there is no qualifying data, including while the initial schedule is loading. Upcoming dates retain a refresh action and the notice that voice-over availability may be later; a failed refresh explains that already confirmed dates remain visible. Watch Party, shop and Premium remain navigation destinations rather than extra first-screen panels.

## Elevation & Depth

Use neutral translucent glass only behind controls, subtle white borders, and a restrained glow on the primary watch action. Gradients provide legibility without applying blur or brightness filters to artwork. Dedicated landscapes fill the hero. Portrait fallback artwork is contained to the right on desktop and at the top on phones instead of being enlarged into a blurred background.

## Shapes

Primary and secondary actions are pills with a 999px radius. Carousel arrows and pause are circles. Catalogue cards retain a 16px radius; the full-width hero is intentionally square-edged. SVG icons keep consistent optical size and must have Russian accessible labels when used without visible text.

## Components

| Visual role | Runtime owner | Consumers |
|---|---|---|
| Base, matte, recessed and white controls | `komi-pill-system.css` (`--komi-pill-base`, `--komi-pill-matte`, `--komi-pill-graphite`, `--komi-pill-white`) | Shared pills and segments |
| Rail background and active surface | `komi-icon-rail.css` (`--rail-bg`, `--rail-active`) | Desktop rail and mobile navigation |
| Hero composition and artwork treatment | `komi-hero-senku.css`, loaded after the production bundle | Carousel and matching first-paint surfaces |
| Hover/press easing | `button-animations.css` (`--ease-spring`, `--ease-press`) | Existing interactive controls |
| Catalogue geometry | `komi-media-hub.css` (`--hub-grid-gap`, `--hub-card-radius`) | Catalogue and continue-watching shelves |
| Storefront shelves and card variants | `home-discovery.css`, scoped to `.komi-home-storefront` | Recommendations, continue-watching and release rails |
| Storefront rendering | `home-discovery.js`; `app-main.js` `renderCard(..., { variant: 'discovery' })` | Native detail links and the existing catalogue card owner |
| Release selection and markup | `home-release-shelves.js` | Recent confirmed episodes and existing upcoming schedule |

Hero controls have explicit hover, pressed, disabled and visible keyboard-focus states. The pause button shows the current rotation action through its icon and accessible label. Motion uses a seven-second Ken Burns cycle and a short slide fade; text and the watch action are visible immediately without a staged reveal. Runtime pause/visibility state pauses ambient movement; reduced motion removes autoplay, zoom and parallax while manual navigation remains available. Actual video playback belongs to the media runtime described in `UX-CONTRACT.md`.

The 16:9 watch player, source selector and central play action retain their existing runtime owners. `komi-watch-compact-v6.css` owns the final watch composition and maps `--watch-bg`, `--watch-panel`, `--watch-raised` and `--watch-current` to the shared `--komi-pill-*` tokens. The former red current-episode outline and purple Party action were drift; both now follow the approved monochrome palette. The current row has a white outline and the text «Сейчас смотришь».

Desktop keeps a compact episode rail to the right of the player, with number search and a clear button. The title and episode number sit below the video alongside labelled «Предыдущая» / «Следующая» buttons. Separate «Плеер» and «Озвучка» fields use the established matte controls. On phones the player reaches the content edges; its action strip includes «Серии» and a pair of equal «Плеер» / «Озвучка» buttons which open separate views in the existing bottom sheet. The title, episode navigation, list/Party actions and comments follow in that order. Each panel owns its own scrolling; the watch page remains vertically scrollable.

The homepage rotates its five editorial lead titles once per Kyiv calendar day. The order remains fixed through catalogue refreshes; the Komi promo is always last. Each title uses its own 1280×720 TMDB still, selected by the public media-index episode mapping; the hero title, artwork and watch route switch only after the target still is ready. Warm only the next slide when not constrained, and keep the current slide if the target image fails.

The initial daily hero can paint as soon as the document is parsed and its chosen image has decoded. `komi-home-boot.js` prepares the existing generated hero template; `home-discovery.js` adopts that same mounted image and layout when the application starts. Native watch and catalogue links remain usable during startup. List and carousel buttons stay disabled until their real handlers are available. The temporary preview has the same geometry, typography and artwork as the complete homepage, without introducing another visual layout.

The home first paint uses the existing system-font fallbacks before activating the unchanged web-font families after the hero has had a paint opportunity. Other routes and failed-image startup have bounded release paths. Motion and shared cosmetic styles load without blocking the public hero, then apply in their original cascade position; shop/profile routes promote their cosmetic styles immediately. Mobile navigation and hero geometry remain in the blocking stylesheet set.

The existing advertising SDK starts after document application startup and the first artwork settle, followed by a paint opportunity and idle scheduling. Its publisher, SDK URL and eventual behavior remain unchanged. This keeps third-party download/CPU timing out of the content's initial rendering path; bounded fallbacks cover failed scripts, images and suspended frames.

The five daily 1280×720 stills are served from `assets/hero/daily/` on the same origin. They are byte-for-byte copies of the WebP representations previously delivered by the external provider, with source URLs and hashes in `sources.json`; no recompression or visual changes are introduced. Stable source-key filenames use immutable caching. The first-paint stylesheet omits positively scoped hidden-feature rules while retaining hiding rules, globals and ambiguous selectors; the complete cascade is still loaded afterward.

The main layout reserves at least one viewport of height so the shared public footer stays below the initial screen during the neutral shell, early hero and shelf hydration. The footer remains in normal document flow, including without JavaScript and on direct section routes.

Production combines the three synchronous startup helpers into one local script, preserving their existing order and classic-script scopes while removing two serial requests. The daily lineup is selected before computing any full-catalog hero fallback, so the regular daily hero does not pay for a discarded sort.

Release shelves reuse date/time formatters within one render. The visible Russian labels and local timezone stay the same; recreating the formatters on the next render honors later timezone changes without repeated formatter construction for every card.

Public recommendations retain the twelve best candidates during one catalog pass, using the existing freshness/rating ranking and stable source order for ties. The daily hero computes year labels only for the titles it displays; full-catalog year/episode preparation belongs to the legacy fallback that needs it.

The episode rail is a near-black filmstrip: #0C0C0E panel, #151517 rows, #2B2B2F outlines, #ACACB3 secondary text and a white current/focus outline. The only color comes from 16:9 episode frames. Rows without a verified frame use the episode number on a dark plate, not a repeated title poster. Assistive labels distinguish «Кадр серии» from «Нет изображения». The toolbar keeps number search and list/grid controls together on desktop and wraps in the existing phone sheet. A large number badge survives every image failure. Verified supplemental entries carry their original public numbers and a text label; they are not silently dropped or renamed as OVA. The under-player shelf pairs a balanced title with adjacent transport controls, and puts secondary actions on a separate matte strip. Comments use a #101012 panel with a compact segmented episode/general switch, a #161618 composer and a single dashed empty-state row. On phones the switch sits below the title, and the submit action wraps below the draft on small widths. Keep spoilers, draft state, moderation and login guidance in the existing comment owner. Links in «Свежие серии» always carry the announced episode number. When a season is unknown, resolve only against a unique playable number; show a season choice on ambiguity and an explicit unavailable state instead of falling back to episode one. Header search uses real native focus on suggestions (Up/Down, Enter, Escape), while the guest Watch Party CTA opens the shared login with its own explanation. Shop CTA accessible names must start with their visible action, including «Войти».

The player entry uses an opaque dark loading surface for native watch links and keeps the watch overlay mounted while switching episodes. Overflow actions use the watch action strip as their containing block so long labels and the full-screen button cannot overlap neighboring rows. Retry/source recovery appears after a media error or the viewer's «Видео не работает?» action, rather than occupying space on every embedded-player visit.

The single video pilot is an explicitly branded KomiAnime slide at the end of the home carousel, made from the owner's existing promotional clip. It reuses `hero-hd-art.js` and `komi-hero-senku.css`, with a six-second monochrome loop, its exact first frame, the existing pause control and a catalogue link. It has no anime identity, rating or list action. The first anime slide and its high-priority artwork are preserved; the brand poster and video are deferred until their slide becomes active. Phone, reduced-motion and data-saving states stay on the still image. `hero-video-preview.html` offers the same media in an isolated, labelled noindex preview.

During the winter theme, the final carousel slot uses a still illustration of a snowy evening and links to «Зимняя подборка». Its eight title cards share the recommendation rail and catalogue link styles. The garland follows the home banner and the standalone title header as each scrolls.

## Do's and Don'ts

- Keep watch/list actions and detail-card links tied to the current real catalogue record.
- Use one pause state for progress, autoplay and ambient media; respect reduced motion.
- Keep landscape media unblurred and fall back to a contained portrait when needed.
- Do not restore the old red palette or give the rating a gold accent.
- Do not shrink carousel targets or clip text to make a narrow layout fit.

## Reconciled context

The earlier document described a red palette, 68px rail and 24px-radius hero. The user's approved monochrome work is already implemented in `komi-black-white.css`, `komi-pill-system.css`, `komi-icon-rail.css` and `komi-hero-senku.css`; this update records those decisions rather than introducing another rebrand. The legacy watch/player contracts below remain unchanged.

## Behavior
Source URLs are parsed once by player-core.js. player-runtime.js owns media initialization and disposal, HLS loading, saved position and form validation. player-controls.js binds the solo playback bar to the same video element. Watch Party reuses the media runtime and external embeds synchronize episode/source only. Existing komiStatusFeedback owns transient notices and player and form errors appear inline.

## Verification
`tests/home-storefront.test.cjs`, `tests/home-release-shelves.test.cjs` and `scripts/resume-open-hydration.test.cjs` cover storefront order, ownership of unfinished history, native links, truthful releases and the early-click resume guard. `scripts/build-home-shell.cjs --check` verifies the first-paint hero matches the live renderer. The hero suites retain motion, artwork and hydration checks; `scripts/player-core.test.cjs` retains source parsing and ordered persistence checks. Browser verification covers guest/history layouts on desktop and 375/390px, keyboard controls and filtered genre navigation. A layout fixture does not establish live provider seeking, real two-account or cross-device synchronization; those still require separate live verification. See AUDIT-2026-11-09.md for older runtime limitations.

### AniCoin shop

The shop is a profile fitting room beside a browsable collection of server-priced cosmetics. `komi-shop-v5.css` owns the layout and shop color tokens, scoped to `.komi-shop-studio`. `komi-shop-v6-goods.css` owns shared cosmetic appearances across the fitting room, profiles, comments and Premium studio.

The live profile miniature uses the viewer's avatar and selected cosmetics. Permanent collections show real combinations with browse and try-on actions. The artwork retains its own colors. Native operating-system select popups follow the same behavior as on sibling workflows.

«Витрина» leads into rectangular category chips and rounded status and rarity chips. Selection is white with dark text. The canvas is `#0b0b0b`, card surface `#161616`, and raised controls `#1c1c1c`. Search and the wallet shortcut sit by the heading on desktop. On phones, each facet group has a horizontal rail. «Фильтры» expands in the document flow. The wallet, wishlist, history and appearance tools follow the product grid. The neutral product stage shows each cosmetic at full card width, with the price directly underneath. A wide desktop shows four product columns beside a stable fitting room. At 980px the fitting room becomes a non-modal sheet opened by a trial. Product cards retain two columns down to 320px. Reduced motion disables cosmetic movement.

The fitting room has three real layout rows: a header with Profile/Comment switches, a bounded scroll region, and a separate static checkout footer. Checkout never overlays preview content. An empty trial shows a short hint instead of a zero total and disabled purchase button. Plate trials reveal the comment view; other trials reveal the profile. Filtering preserves the scroll position, while a new trial returns the preview to its top. Nickname product cards use a readable sample, while the fitting room retains the actual account name. Avatar image and fallback are mutually exclusive; local SVG artwork renders all paid reactions without depending on OS emoji fonts. The catalogue renders 24 items at a time and offers explicit Load more. Card geometry is reserved, and no new remote images or fonts are needed for the 48 additions. The preview's XP bar is clearly a style sample, never a fictional user level. Purchased/equipped states and cost remain separate. Purchase confirmation is a shared native dialog styled with the same tokens; its composition shows the exact items, total and resulting balance. Preview never spends coins or changes the profile.

Reconciled shop drift: the previous large weekly feature and dense wrapped category rows delayed access to products on phones; they are replaced by compact collections and native filters. The previous browser confirmation is replaced by the app-owned dialog. Hard-coded sample XP identity is removed. Older shop CSS remains an upstream cascade input; this layout owner deliberately replaces those screen-level rules rather than adding another separately loaded skin.

### Profile: identity, navigation, then content

The user requested a closer profile reference to Senku on 25 November. `profile-studio.css` now centers the avatar, name, cosmetics and profile actions over the existing cover, with a natural-height header and an 88px avatar. One summary strip places XP beside list, episode, time and friend metrics; unverified metrics display an em dash. This replaces the earlier left-aligned tall card and repeated numerical panels. The studio layer maps its surface and control aliases to the shared `--komi-pill-*` tokens; personal animated media, purchased frames, nickname styles and music retain their existing owners.

The profile has a 1240px maximum width. Overview, lists, owner-only history and friends are primary navigation; a native «Ещё» disclosure holds achievements, wall and owner-only activity. Only the primary row scrolls horizontally, so the disclosure stays visible and its popup is not clipped. The selected section remains a white pill. Profile editing opens the existing settings panel; «Оформление» opens the existing Premium studio. The tools for collections and import belong inside Lists, not the primary navigation.

Overview leads with at most two real unfinished resume cards when available, then a compact list distribution beside viewing genres (stacked on phones), and actual favorites with a single add action. List rows use subtle grayscale markers and real counts; an empty profile gets no fabricated percentages or rating graph. Premium retains six favorite positions without drawing empty placeholders for every unused slot. The quieter side column contains the owner’s private activity (episodes marked since Monday UTC and server-confirmed check-in streak), up to three achievement previews and friends. Full achievements and all account actions remain in their own sections. A signed-out visitor at the own-profile route gets the existing explicit sign-in screen.

At 860px the overview becomes one column; at 620px the summary becomes two columns with XP spanning both. Header text wraps naturally, cards retain accessible names, and focus is restored to the selected primary control or the disclosure summary. Motion never delays content, and reduced motion removes hover/entry transforms.

### Home image first paint

The hero keeps a neutral, correctly sized backdrop before artwork arrives or when all sources fail. Do not render the generic Komi logo as a fullscreen image or use its dimensions to classify the hero. Known portrait fallbacks remain portrait even before decode. Near the viewport, the recommendations rail starts only its first two covers immediately; the rest remain visibility-loaded. Reserve the card geometry without flashing logo thumbnails while images arrive.

A portrait-only slide still needs a banner composition on wide screens. Use a right-hand crop with preserved aspect ratio and feather the left edge into the text field. Do not put the original portrait in a narrow strip or stretch it into a blurred full-width background. Keep landscape art and mobile portrait positioning independent.

### Header quick menu

The single native header disclosure keeps navigation, sound, sign-in and dynamic account controls. Its matte graphite popover pairs the two social links above the site sections, then separates settings and account actions with a hairline. Rows use a common 44 px target and consistent 17 px outline icons. Open and close share a short opacity and position transition on supporting browsers. Reduced motion opens and closes immediately. On phones the disclosure also carries the shortcuts omitted from the bottom dock. The shorter phone hero brings the recommendation rail closer to the top, and the catalogue puts the filter sheet trigger beside its title.

### Search and footer correction (26 November 2026)
The v5 catalogue search is a single outlined flex surface: search icon, transparent borderless text input, and conditional clear button. Its wrapper owns keyboard focus feedback. The home browse link is a compact end-of-list action; all site and social links live in the native shared footer. The footer reserves clearance for the community launcher and mobile dock without duplicating navigation.

### Catalogue contact prints
Existing AniCoin products are displayed in miniature versions of the surfaces
where they appear. The scene is a dark film contact print with registration
marks: profile header, hover card, comment or watch room. Use the product's
existing cosmetic classes inside, without retinting the purchased item.
Card copy names the exact slot, not just «Профиль». Preserve the shared
renderer, filters, fitting room, native confirmation and server quotes.

### Station 00:17 collection
Two custom cinematic SVG prints, after-hours rail infrastructure and moving
rain. Let warm train windows be the only amber focal point. No third-party
art, remote asset dependencies, auto-playing video, or background redraw
effects. Respect reduced motion. Archiving a card changes store discovery
only; owners keep item IDs, fitting, visibility in inventory and equipment.

### Anime foil titles
Centered enamel badge over a dark scene, a single emblem and a narrow traveling
reflection. Color belongs to the title, not the rest of the shop. Real title
IDs pick the same emblem and palette in cards, fitting, Premium studio and
public profile. Idle shop cards stay still; user hover or keyboard focus plays
the sheen. Reduced motion has a static highlight and high-contrast mode keeps
the text readable. Old names, prices, inventory and equipment remain intact.

### Title gallery
Only titles are offered for new cosmetic purchases. Other IDs, prices, gifts,
equipment, history and ownership stay intact; existing owners manage them in
«Мои предметы». The main view shows distinct effects: a stylized scarlet
droplet, cold blade trail, purple mist, sparks, petals, stars and classic foil.
Contexts share one badge, with no flash and stable metrics. The store is still
until hover/focus; fitting and profile animate unless reduced motion is active.

### Character study titles
Fan-made profile badges combine an original small emblem with a personal motion
study. Show the character and work on each shop card to make the catalog
searchable and the inspiration explicit. Keep the first frame still in the
catalog; motion is opt-in by hover, keyboard focus or fitting. Never obscure
the name or use flashing, imported assets or franchise logos.

### Live profile cosmetics
The catalog deliberately reopens four slots for four new IDs only. Retired inventory and refunds are not reversed, and the 40 existing title treatments keep their prices. The four physical motifs are lacquer with a restrained crimson crack, a stroked ink signature, a strip of print panels, and a warm pool of cinema lamplight. Animate only the relevant component; honor reduced motion and avoid movement on initial XP hydration. A cinematic showcase displays at most three actually saved favorites, and does not grant access to private data. A neutral poster sample appears in a fitting room with no favorites. The new cosmetics are direct purchases; the existing gift list continues to show eligible titles only.

## Tokyo Ghoul collection · foil booster

The package is a single, crimped foil object, not a full-bleed banner or a
chest. Komi's neutral navigation/actions stay intact. In the collection only:
ink #151217, oxblood #411C2B, foil #7B263B, silver-pink #E4C5C9. Use a framed
2:3 collectible face, a real roster number, and the existing rarity colors.
Names sit above the lower foil edge; locked art stays solid black, with no
visible name or color image before a reveal. Maintain the same purchase,
confirmation, price, odds and keyboard/reduced-motion behavior.

### Series 01: field dossier and album

Owners open one dossier at a time using a real button on a card. The reverse
uses an ink archive grid, original spoiler-free notes and existing roster
numbers; it is absent, not merely hidden, on unowned cards. One short glint
emphasizes existing rarity labels. Reduced motion swaps the sides instantly.
The compact 18-slot album links to the matching card, revealing its grid slot
if a filter hides it. Neither inspection nor album navigation uses the network
to mutate ownership, coins or progress.

### Collection worlds

Four shelves (Ghoul, Jujutsu, Frieren, Alchemist) share the same ownership rules
but use burgundy ink, violet seals, warm parchment and brass-blue respectively.
Use full-body art only when inspecting an owned card. The native viewer places
the full illustration left and a compact spoiler-free dossier right. At phone
width they stack; Escape closes and restores focus. A pull uses one short,
non-flashing motif specific to the character, stopped entirely by reduced
motion. Keep new booster storage separate and always use the existing wallet.

### Cel-art expansion

Keep outlines dark and expressive, with flat two-tone cel shadows and no
photographic smudging or synthetic bloom. Each character gets a distinctive
pose and faithful silhouette. The card print crops closer than the archival
full-body viewer. The three newer shelves each carry ten characters; the
original eighteen and their collection identifiers do not change.

### Collector interaction

The server fixes a pack's slots before the peel. The peel uses a regular button
and an optional horizontal gesture. Picking a slot commits the card and price
together. The reveal shows every face briefly and keeps the chosen card in view.
Reduced motion goes straight to the confirmed result.
Search matches names only for owned cards; rarity is available for locked
slots without exposing identities. The profile showcase is off by default and
publishes only an owner's three intentionally saved, server-verified card picks
to visitors able to see that profile. No inventory, transaction or wallet
metadata is part of the showcase.

### Collector deluxe

Each world uses a distinct physical wrapper and manga paper treatment. Twelve
selected hero assets were replaced after comparative review, not the existing
ownership IDs. Arcs and completion stamps are informational; the final slot
shows a quiet recap and does not add further card rewards. Private opening
history reads server timestamps and can repeat the scene without a purchase.
A completed series can optionally supply an authored profile background
without deleting the existing custom banner. A manually requested poster
includes only game artwork, character name, series, rarity and catalogue code.

### Collector navigation
«Все карты каталога» shows the whole series, with silhouettes for locked cards. «Моя коллекция» shows the player's cards. «Открыть пак» owns the pack shelf and checkout. All three use the same active series. Journal replays return to the album.

### Shop fitting refresh

The general catalog has no promotional hero before products. Quick categories show only available inventory; all categories, price filters, and sort share one native disclosure. The anime-title shelf is an optional compact preview in Titles only. Cards use the existing renderers and distinct in-context displays, not stock art. The fitting room compares confirmed equipped slots with temporary trial slots without mutating either set; reaction previews remain separate from profile cosmetics. Empty fitting rooms no longer occupy screen space. Existing checkout, ownership, gifting, inventory, CSS token ownership, and verified server prices are retained.

### Seasonal cosmetics and anime sets

The store previews cosmetics in the existing card and fitting layouts. Illustrated frames use local transparent WebP artwork with a clear portrait opening. Layered scenes keep the base stationary while painted pieces and optional particles move independently. `komi-shop-v6-goods.css` owns these layers, comment styles and the shared fitting/profile treatment. Frame cards animate while visible, hovered or focused. The fitting room and public profile use the same artwork and honor reduced motion and device preferences. Turning off particles keeps painted moving pieces visible.

The wishlist and AniCoin history use compact disclosures below the store shortcuts. A pressed heart appears beside an eligible card, and a matching text action remains available in the wishlist. History rows use tabular signed amounts and preserve the item name on narrow layouts. Collection routes put posters and actual watched marks beside the stamp. The warm festival stamp and violet explorer stamp share one renderer between the route and the profile. Only an earned profile stamp enters with motion, respecting the device and site motion preferences.

### Shop and pack comfort refinement

In the shop, keep the animated sample as the visual anchor but reduce the height of each product card. Place «Примерить» and the price-bearing purchase action next to one another, retain the full product label and item-specific accessible names, and use shorter fast categories without changing their underlying filters. The established graphite and white tokens are unchanged. Cosmetic art retains its individual colors.

In «Паки», use the existing foil wrapper as the visual anchor of the selected pack, not a second decorative banner. On phones, the user opens its details immediately from the chosen tile. The bottom panel shows the wrapper, series, collection progress, and the next valid purchase action without asking them to scroll past all the other packs. On desktop, show the shelf and selected pack beside each other. Keep «Коллекции» a separate album surface. Retain existing animated reveals and the static composition when reduced motion is enabled.

### Collector foils

The fourteen series share dark rounded surfaces. Illustrated fronts use a painted location for each series and a foil edge keyed to rarity. The catalog contains 314 characters. The three latest collections use a moonlit Tokyo skyline and study, a blue-and-gold hero stadium, and a violet dungeon. Each has a foil wrapper, a profile cover, and themed album pages. The scene behind Aizen and Gin shows the dunes of Hueco Mundo. The fullscreen inspector has four planes for the scene, transparent character art, foil and metadata. Montserrat carries the character name and Inter carries the details. The top of the frame shows the copy's issue number and the number issued so far. The dossier also shows the stable catalogue code. The collection palette uses #09090D for the canvas, #12141D for surfaces, and #9147FF and #FF454F for epic and legendary effects. These tokens live in komi-collection.css. Locked slots keep black silhouettes. Journal replays use the card already in the album.

### Animated character backgrounds

Each location has its own moving weather behind the character cutout. The album plays one short pass as an owned card enters the viewport. Revealed cards carry the same scenery. In the full-screen viewer the weather loops and can be paused or replayed. The character, text and controls stay legible above it. Reduced-motion users see the composed still.

### Physical opening and album rewards
The printed foil, file envelope and stamped wrap share the same cut across the crimp and pouch. Pulling the crimp bends the shell and reveals creases. The pack plays light and sound cues in the palette of its series. The strip tears away, light crosses the seam, and each card rises along its own path before settling into the fan. Every slot uses the same back and light before the choice. The fan settles over 2.11 seconds. After the server confirms the slot, the chosen card lifts and pauses before turning into the painted scene. The surrounding cards fade into the 3.55-second reveal. The animation uses the series colors. Rarity appears on the result card. After the first completed pack, quick opening provides a shorter deal and reveal. Reduced motion shows the composed stills. The result shows the affected album pages and stamps a just-completed page. The primary action fills the exact album slot. The downloadable postcard pairs the painted scene with the confirmed copy number.

### Кинозал Komi
The watch page keeps the moving frame as its only saturated surface. Use a short title and episode line above the frame, an adjacent playback strip with one white next action, and quieter list, Party and theater actions below it. Show source controls and recoverability outside an external iframe; do not imply we control it. The episode rail uses genuine frames or a deliberately numbered fallback, distinct special episodes and progress only from known timing.

Reference refinement: keep the film artwork visually dominant, like a quiet personal theater. The episode rail should read like a list rather than a wall of cards; save outlines for focus and the current episode. The native control overlay is legible without extending a separate chrome block, and discussion starts on a fine divider with comfortable line length. Preserve decorated/pinned comments and the external provider's own UI.

Desktop reference layout: open with the film frame and rail in the same row. Place the title and a compact playback strip directly beneath, within a normal-height desktop viewport; on phones retain the short identifying header above the picture. Keep source interaction outside cross-origin video, and preserve the native player's separate controls.

Advertising/source guard: an external or unverified source never launches automatically, including from previously remembered studio choices or the next-episode path. If a verified direct source is absent, preserve the 16:9 stage and explain the choice. An explicit click can open another source for this episode only; warn that source can show advertising. Desktop native video can offer the compact pill above the picture; external UI stays independent and our pill never overlays it.

Second watch reference: on desktop align rounded previous/next controls with the title under the 16:9 frame, and place the native source pill over the upper-left corner like a single cinematic HUD. Reserve the round monochrome Play for the first-party player; use real SVG iconography rather than emoji. Keep an external stream's selector outside the frame, and use dim existing title artwork in the pre-consent placeholder. Phone keeps the mobile sheets and dock. Never replace a provider's own controls. When no verified ad-free source exists, mount the ordinary episode player immediately and label it; reserve the separate consent gate for explicitly restricted playback.

Under-player controls use the picture HUD's round hit targets and graphitic pill buttons. Keep list and favorite together, utilities in travel order, and move the co-viewing action to the opposite desktop edge without changing the tab order. Phone actions wrap naturally without shrinking 44px targets. Discussion uses a segmented pill for the two real scopes (episode and title), a soft standalone multiline input, and an ordinary submit action. Keep the author/sign-in hint and decorated comments intact.

### Collection: second wave
Наруто is a dusk-colored paper scroll; Блич is porcelain, cold ink and a diagonal blade of light. Both earn their own stage and wallpaper. Keep eight worlds on one shelf, four across on wide screens and two on a phone. Each of the six earlier albums gets a new optional group of four heroes at the end of its original serial order. Earlier cards, receipts, completed pages, earned profile backgrounds and the 50 AniCoin price stay intact. Pre-expansion clients draw only from the roster they know; new packs use the next purchase API. Rarity changes presentation, not the fairness of the missing-card pool.

### Collection: third wave
The Captain's Log is chart paper with a brass compass and a tide of ink; Bureau Tape is a red-green VHS sleeve with one modest tracking pass and no flashes; Hunter License is a moss-colored expedition folio, a contour map and field stamps. Each contributes a 20-card album with separate lock silhouettes, one look for its pack tear/pick moment, personal scene accents in the viewer, and a wallpaper for completing the album. No new currency, purchase type or positional odds.

### Public title preview: external playback notice

Keep the watch link as the primary action on the server-rendered title preview. Directly below it, show one quiet monochrome notice when the catalog has an eligible external embed but no confirmed ad-free stream for the title. Reuse the actual player's source classification; do not infer ad-free status from a direct link or embed text. The notice is informational only: do not embed or automatically open third-party media, change the watch URL, or change any explicitly selected playback restriction. No notice is needed for a metadata-only title.

### Украинские релизы Mikai
Place one compact disclosure for other viewing options below the watch stage. The line under the title identifies only the active provider and the selected track. Never label the main player with a language from an optional provider. Keep Ukrainian voices distinct from subtitles and credit the team and Mikai. Metadata must load on demand and never block the standard player. No URL from a provider is embedded until explicitly allowed for KomiAnime; even then label it as external and open only on request. Licensed records link to legitimate availability on Mikai rather than substituting streams.

AniHub and Hikka are independently loaded catalogue links based on an exact MAL ID, not playback sources. Their links remain usable if the Mikai lookup fails. On AniHub, only the explicit Ukrainian dubbing field permits the label; on Hikka always label the link as a title card.

Show RUS, UKR and the SUB qualifier beside the actual player/track only when the source metadata identifies it. In the Mikai player, select a provider first, then offer only that provider's credited tracks and their exact episode numbers. Use “язык не указан” when the active track has no language marker rather than guessing from the provider.


### Default audio language

Registration shows a quiet optional field before the Google or email paths. It uses the existing dark auth input and a native select so keyboard and touch behavior stay platform-owned. The owned profile offers the same choices and inline save feedback; this preference changes playback, not the interface language.

## Catalog first screen · 30 November 2026

Prioritize at most the first applicable external poster in the first two slots.
The remaining cards use the browser's lazy loading. In default browsing, prefer
the same year/rating order at first paint and in the interactive grid. Keep
these first real cards while the catalog loads; do not display a partial count
as final or temporarily swap in another set of covers. Reuse the exact poster
node when ID and URLs match. Query/filtered routes still render their own data.

## Stable home on reload · 30 November 2026

The bundled collection paints the editorial hero only. A cold visit does not
show temporary recommendations from that slice. A valid saved public snapshot
can populate shelves immediately on a repeat visit; refresh data in the
background without shuffling public cards that are already visible. Keep the
decoded daily hero image mounted when matching live metadata replaces its
text. Personal resume cards must still leave the DOM when the account changes.

## Shop display refinements

Treat an equipped item as part of the site, not as a graphic sticker on top. Shop comments use the same authored dialogue layout as playback: author and time on a quiet header, readable text, one material accent, reactions on their own row. Reaction silhouettes are legible at rest; a short animation runs on explicit interaction, never in the catalogue grid. A level skin must communicate the next step as clearly as the default progress indicator. Favorites put the actual anime artwork first: three poster-sized slots with readable titles and an honest, labeled example only in the shop. Existing category labels, prices, ownership and theme controls are unchanged.
