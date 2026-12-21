# Riffbook

A tab player for practice that runs in the browser. Open Guitar Pro, MusicXML or plain-text tabs, slow them down, loop the hard part, train speed step by step, and play along with a synced YouTube video. Practice time is tracked per song.

"Riffbook" is a working name. Change it in `js/config.js`, `manifest.webmanifest` and the `<title>` of each page.

## What it does

- **Player:** tab, notation or both; speed 25–150 %; loop a section by dragging across bars; speed trainer that adds a few percent each loop; metronome and count-in; three sizes. Tabs with several parts (lead, rhythm, bass) show one part at a time as a stack of sheets: the tabs above the score bring another part to the top while everything keeps playing, and each part can be muted. Under the score, a 3D guitar (`js/guitar3d.js`, drawn with three.js) shows the part on top: the notes being played glow on their frets, the next ones wait as dark discs, plucked strings shiver, and the camera glides along the neck to follow the hand. The guitar is modelled in code (real fret spacing, a rosewood board painted on a canvas, headstock and tuners, body with pickups and bridge, or a sound hole on an acoustic; a capo when the tab has one). three.js is loaded only when the guitar is first shown. Under More it can be switched to the flat neck (`js/neck.js`) or hidden; without WebGL the flat neck is used. In the editor the 3D guitar takes the flat neck's place while the tab plays.
- **Adding tabs:** upload `.gp`, `.gp3`–`.gp5`, `.gpx`, MusicXML (`.xml`, `.musicxml`, `.mxl`), Capella (`.capx`) or alphaTex (`.tex`) up to 5 MB, or paste a plain-text tab. Text tabs carry no rhythm, so each bar's spacing is fitted to sixteenths, thirty-seconds or triplets and every bar comes out full; tuning is read from the string names (`D|` on the low string becomes drop D). Text after a bar line (`x2`, `repeat`), palm-mute lines, long dashes from web pages, bends with their target (`7b9r7`) and harmonics (`<12>`) are understood, and a "Track 2" heading or a system with a different number of strings becomes its own layer.
- **Tab editor** (`#/create`, or **Edit tab** on any of your own tabs): type frets into a tab grid or tap them on the guitar neck, and the score is redrawn underneath as you go.
  - The neck is drawn in CSS: rosewood, nickel frets, a bone nut, pearl dots, wound low strings (bronze on acoustic) and the body with a pickup at the end. Frets get narrower up the neck, but never below 38 px on a phone. It slides to follow the notes you're on, and while playing the notes light up as they sound.
  - **Layers:** up to 8 parts that play together, such as lead, rhythm and bass, each with its own name, instrument (acoustic, electric or bass), tuning and capo. Bars, time signatures, tempo changes and sections are shared; deleting a bar deletes it from every layer. Every layer plays through the one amp set on layer 1, because the synth mixes all parts before the amp.
  - Note lengths from whole to thirty-second, dots and triplets.
  - **Effects** menu with two tabs, applied to the note or beat at the cursor or to a whole selection:
    - *Note:* hammer-on/pull-off, dead notes, ghost notes, ties, staccato, left-hand tapping, trills (with the trill fret); bends of ¼, ½, full, 1½ or 2 steps, shaped as a bend, bend and release, pre-bend or pre-bend and release; legato and shift slides, slides out downward or upward, slides in from below or above; natural, artificial, pinch, tapped and semi harmonics; normal or wide vibrato; accents and heavy accents.
    - *Beat:* palm mute, let ring, fade in; tremolo picking in eighths, sixteenths or thirty-seconds; down or up pick strokes; down or up strums; tapping, slap and pop; grace notes before or on the beat (they take no time of their own); dynamics from ppp to fff (they last until the next change); chord names and text above the tab.
  - The grid writes these the way tabs do (`7b9r`, `<12>`, `/5`, `~~`, PM, PH, TP16, ⊓ V, ↓ ↑, dynamics in italics), and draws repeat signs and ending brackets.
  - Per-bar time signatures, section names, tempo changes, repeat start, repeat end with how many times it plays, and alternate endings (1, 2, or several at once). Add, duplicate, copy, paste and delete bars. Undo and redo.
  - Each layer has its own volume and pan, in its tab's menu.
  - Each bar shows when it is too short (click the striped gap to fill it with rests) or too long. A bar that is too long is played and saved with a time signature that fits everything in it (a 4/4 bar holding six beats plays as 6/4), so the next bar waits for it instead of starting on top of its last notes.
  - Instrument: acoustic guitar (steel or nylon, with room sound) or electric guitar (6, 7 or 8 strings, clean or through a Crunch, Lead or Metal amp with gain, bass, middle, treble and room controls). Tuning presets per string count or your own tuning; capo.
  - The tone is worked out in the browser (`js/tone.js`): the synth plays a clean guitar into a pre-gain and soft-clipping stage (two for Lead and Metal), the amp's own mid curve, a tone stack and a steep speaker-cabinet roll-off, then widening, echo (Lead) and room. Levels are matched so switching sounds doesn't jump in volume, and a soft clipper keeps peaks below full scale. Notes you write are previewed through the same synth and amp. It's saved with the tab as a comment line, so the tab page plays it the same way.
  - Hear each note as you write it; Space plays from the cursor and the grid follows the playback.
  - Unsaved work is kept in the browser and comes back after a reload. Download as Guitar Pro (`.gp`) or alphaTex.
  - Guitar Pro and other files open as an editable copy; every guitar and bass part becomes a layer; what the editor can't show yet (drums and other parts without a tab, second voices, pick slides, arpeggios, feedback harmonics) is listed first, and the original is never overwritten.
- **Covers:** each tab is a record. Pick an image or a plain colour for its sleeve; the tab's page takes its colours from the cover (dark covers give a dark page), and the record spins while the tab plays. Images are cropped and re-saved in the browser, so camera data such as location is never stored.
- **Library:** your songs as a vertical column of sleeves: the one in the middle faces you, the ones above and below tilt away. Scroll, drag, use the arrow keys or the rail to move through them; the page takes the middle record's colours as it arrives, its vinyl slides out and spins, and clicking it opens the tab. Each tab can have a genre (black metal/DSBM, doom, metal, punk, rock, indie, blues, jazz, folk, classical, pop, other), which sets the page's colours when there is no cover, the heading type, film grain for the darker genres, and how fast the record turns.
- **Lectern:** lessons written for the site (`js/lessons.js` plus the exercises in `js/songs.js`), filtered by level (beginner, intermediate, advanced), category (warm-up, technique, scales, chords, rhythm, theory) and search. Each lesson is an explanation and an exercise to play along with.
- **Dark mode:** Auto (follows the system), Light or Dark, from the button in the header. Dark mode also darkens the score sheet. `js/mode.js` applies it before the page is drawn.
- **Private by default:** every tab is private. Signed-in users can make a tab public only by saying why they may share it (own song, public domain, permission). Private tabs are never listed or searchable and have no share links.
- **Studio sound** (tab pages, on by default, button in the playback bar): the song is rendered ahead of time, one layer at a time, and played back as a mix (`js/studio.js`). Rhythm guitar through a driven amp is played twice, once with each sound bank, and spread hard left and right; a lead part gets a smoother lead amp in the middle; bass gets its own bass amp instead of the guitar's; drums and other instruments get a gentle compressor. The layers stay separate until the speakers, so muting one is instant; a glue compressor, a room and a limiter sit on the mix. The live synth plays while the song is prepared (a few seconds; about 6 s for a 4-minute, 3-layer song on a desktop), for a count-in, and in the editor. A new practice speed is rendered again so slow playback keeps its pitch; until it's ready the last version keeps playing with the tab following it. Rendering runs through a hidden second player that shares the song. Layers are kept apart at 32 kHz or better within about 130 MB of memory; songs with more layers or length than that are mixed into one stereo layer as they're made (muting a layer then renders the song again without it), and a song too long even for that keeps the live sound.
- **YouTube:** paste a link to play the video next to the tab through YouTube's embedded player (privacy-enhanced `youtube-nocookie.com`). Sync by tapping the first beat of each bar while the video plays; **Video sound** then makes the tab follow the video. Nothing is ever downloaded from YouTube.
- **Accounts (optional):** email and password, optional Google, password reset, download my data, delete my account. Tabs, videos, sync points and practice time sync across devices. Tabs saved in the browser before signing in can be moved into the account.
- **Legal pages:** `privacy.html`, `terms.html`, `copyright.html` (takedowns, with a Report button on public tabs), `credits.html`.
- **Starter songs:** two public-domain melodies in the library; 17 lessons and exercises in Lectern.

## Run it locally

```
python -m http.server 5190 --directory riffbook
```

Then open http://localhost:5190. Without a Supabase project, everything is kept in the browser (IndexedDB) and the account pages say accounts aren't set up.

## Before publishing

1. **Contact email:** set `contactEmail` in `js/config.js`. It appears on the legal and report pages.
2. **Legal placeholders:** replace every `[[FILL IN: …]]` in `privacy.html` and `terms.html` (your name, Supabase region, hosting provider). Have someone check the pages if the site gets real users.
3. **Accounts:** already connected to the Supabase project `riffbook` (Frankfurt), with `supabase/schema.sql` applied. Still to do in the Supabase dashboard: in Authentication > URL Configuration, set Site URL to the site's address and add it to Redirect URLs, so confirmation and reset links work. Supabase's built-in email only reaches your own team's addresses, a few per hour, so set up custom SMTP (Authentication > Emails) before real users sign up. For Google sign-in, enable the Google provider and set `googleSignIn: true`.
4. **Reports:** read them in the Supabase dashboard (Table editor > `reports`). To take a tab down, set `is_public` to false or delete the row.

After changing a file, bump its `?v=` in `index.html` and the `CACHE` name in `sw.js`, so installed copies update.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `styles.css` | The page and its design |
| `js/app.js` | Screens and routing |
| `js/cover.js` | Cover images, colours taken from them, genres and moods, dark mode, the spinning record |
| `js/lessons.js` | Lectern lessons |
| `js/mode.js` | Applies dark mode before the first paint |
| `js/player.js` | Player, looping, speed trainer, YouTube sync |
| `js/guitar3d.js` | The 3D guitar, modelled in code and drawn with three.js |
| `js/neck.js` | The guitar neck drawn in HTML and CSS, for the editor and tab pages |
| `js/editor.js` | Tab editor: the grid, fretboard, alphaTex writer and reader |
| `js/tone.js` | Amp, speaker cabinet and room for the guitar sound |
| `js/studio.js` | Studio sound: renders each layer ahead of time and mixes it |
| `js/texttab.js` | Plain-text tab to alphaTex |
| `js/store.js` | Browser storage and practice time |
| `js/cloud.js` | Supabase sign-in, tabs, files, reports |
| `js/songs.js` | Starter songs |
| `supabase/schema.sql` | Tables, row-level security, storage bucket |
| `vendor/alphatab/` | alphaTab 1.9.0 (MPL-2.0), its font and SoundFont, unmodified |
| `vendor/soundfont/` | FluidR3 Mono GM sound bank (MIT, from MuseScore 3.6.2) with its licence; loaded after the small Sonivox bank so playback never waits |
| `js/transcribe.js` | Recording to tab, on the device: runs Basic Pitch, finds the tuning and tremolo picking, splits bass and lead onto their own layers, then fits the notes to a beat grid, strings and frets |
| `vendor/basic-pitch/` | Spotify's Basic Pitch model (Apache-2.0), loaded only when someone turns a recording into a tab |
| `vendor/three/` | three.js 0.170.0 (MIT), loaded for the 3D guitar |
| `vendor/tfjs/` | TensorFlow.js 3.21.0 (Apache-2.0), loaded with the model |

## Not in this version

Separating instruments by sound. A recording is split into layers by register only: notes under the guitar's lowest string become a bass layer, and with a distorted sound a melody well above the chords becomes a lead guitar layer. Two guitars in the same range stay on one layer, and keyboards or vocals in the guitar's range are heard as guitar. Recordings are turned into tabs on the device with Basic Pitch, which works best when the guitar is alone or stands out; with drums, bass and vocals in the mix it misses more notes. Tremolo picking is written as tremolo marks on chords that last as long as they ring.
