// Lectern: lessons written for this site. Each one is a short explanation and an exercise to play along with.
// Levels: Beginner, Intermediate, Advanced. Categories: Warm-up, Technique, Scales, Chords, Rhythm, Theory.
window.RB_LESSONS = [
  {
    id: 'lesson-low-e-notes',
    category: 'Theory',
    level: 'Beginner',
    palette: { base: '#e9e4d8', accent: '#002fa7' },
    title: 'Notes on the low E string',
    summary: 'Learn the natural notes from the open string to the 12th fret.',
    body: [
      'Music uses seven letter names: A B C D E F G. Between most neighbouring letters there are two frets (a whole step). The two exceptions are E to F and B to C, which are only one fret apart (a half step).',
      'On the low E string that puts the natural notes at frets 0 (E), 1 (F), 3 (G), 5 (A), 7 (B), 8 (C), 10 (D) and 12 (E again, one octave higher). The frets in between are the sharps and flats: fret 2 is F♯ or G♭.',
      'Say each note name out loud as you play it. Once this string is solid, the same pattern works on the high e string, which has the same notes two octaves up.',
    ],
    tex: `\\title "Notes on the low E string"
\\tempo 70
\\track ("Guitar") { instrument electricguitarclean }
.
:4 0.6 1.6 3.6 5.6 | 7.6 8.6 10.6 12.6 | 12.6 10.6 8.6 7.6 | 5.6 3.6 1.6 0.6`,
  },
  {
    id: 'lesson-power-chords',
    category: 'Chords',
    level: 'Beginner',
    palette: { base: '#1b1b1b', accent: '#ff4f00' },
    genre: 'rock',
    title: 'Power chords and fifths',
    summary: 'Two notes, one shape, most of rock and metal.',
    body: [
      'A power chord is a root note, the note a fifth above it (seven frets higher in pitch), and often the root again an octave up. It has no third, so it is neither major nor minor. That is why it sounds clean under heavy distortion.',
      'The shape: root on the low E or A string with your first finger, then two frets up on the next two strings with your third and fourth fingers. Move the same shape anywhere; the root note names the chord (G5 has its root on G).',
      'Mute the strings you are not playing with the underside of your first finger. Play the progression E5, G5, A5, C5 with steady down-strokes.',
    ],
    tex: `\\title "Power chords and fifths"
\\tempo 90
\\track ("Guitar") { instrument overdrivenguitar }
.
:4 (0.6 2.5 2.4) (0.6 2.5 2.4) (0.6 2.5 2.4) (0.6 2.5 2.4) | (3.6 5.5 5.4) (3.6 5.5 5.4) (3.6 5.5 5.4) (3.6 5.5 5.4) |
(5.6 7.5 7.4) (5.6 7.5 7.4) (5.6 7.5 7.4) (5.6 7.5 7.4) | (3.5 5.4 5.3).2 (3.5 5.4 5.3).2`,
  },
  {
    id: 'lesson-minor-pentatonic',
    category: 'Scales',
    level: 'Beginner',
    palette: { base: '#0f1c38', accent: '#e3a63d' },
    genre: 'blues',
    title: 'Minor pentatonic, first shape',
    summary: 'The five-note scale behind most blues and rock solos.',
    body: [
      'The A minor pentatonic scale has five notes: A C D E G. In fifth position every string gets two notes, played with your first finger on fret 5 and your third or fourth finger on fret 7 or 8.',
      'Use the first finger for every note on fret 5, the third finger for fret 7 and the little finger for fret 8. Keep your thumb behind the neck, roughly behind your second finger.',
      'Play it up and down with alternate picking (down, up, down, up). Move the whole shape so your first finger sits on a different fret and you get a different key: on fret 12 it is E minor pentatonic.',
    ],
    tex: `\\title "Minor pentatonic, first shape"
\\tempo 80
\\track ("Guitar") { instrument electricguitarclean }
.
:8 5.6 8.6 5.5 7.5 5.4 7.4 5.3 7.3 | 5.2 8.2 5.1 8.1 8.1 5.1 8.2 5.2 | 7.3 5.3 7.4 5.4 7.5 5.5 8.6 5.6 | 5.6.1`,
  },
  {
    id: 'lesson-hammer-pull',
    category: 'Technique',
    level: 'Beginner',
    palette: { base: '#e4ebe2', accent: '#2c7048' },
    genre: 'indie',
    title: 'Hammer-ons and pull-offs',
    summary: 'Play two notes with one pick stroke.',
    body: [
      'A hammer-on sounds a higher note by bringing a finger down hard onto the string, without picking. A pull-off does the opposite: you pull the finger off the string slightly sideways so it plucks the lower note that is already fretted.',
      'Pick only the first note of each pair. The second note should be almost as loud as the first; if it fades, hammer closer to the fret wire and pull off with a little more snap.',
      'This exercise alternates hammer-ons and pull-offs between frets 5 and 7 on the G string, then frets 5 and 8 on the B string.',
    ],
    tex: `\\title "Hammer-ons and pull-offs"
\\tempo 70
\\track ("Guitar") { instrument electricguitarclean }
.
:8 5.3{h} 7.3 5.3{h} 7.3 7.3{h} 5.3 7.3{h} 5.3 | 5.2{h} 8.2 5.2{h} 8.2 8.2{h} 5.2 8.2{h} 5.2 |
5.3{h} 7.3 5.3{h} 7.3 5.2{h} 8.2 8.2{h} 5.2 | 7.3.1`,
  },
  {
    id: 'lesson-palm-muting',
    category: 'Rhythm',
    level: 'Beginner',
    palette: { base: '#151515', accent: '#d01c2a' },
    genre: 'metal',
    title: 'Palm muting',
    summary: 'The tight, chugging sound under heavy riffs.',
    body: [
      'Rest the side of your picking hand on the strings just where they leave the bridge. Too far forward and the note dies completely; too far back and it rings open. Move it until the low E sounds short and thick.',
      'Play the muted eighth notes with down-strokes only, then lift your hand for the two open power chords and let them ring. Switching between muted and open is what gives a riff its shape.',
      'Keep the eighth notes even. A metronome at a slow tempo helps more than playing fast and loose.',
    ],
    tex: `\\title "Palm muting"
\\tempo 100
\\track ("Guitar") { instrument distortionguitar }
.
:8 0.6{pm} 0.6{pm} 0.6{pm} 0.6{pm} (0.6 2.5 2.4).4 (0.6 2.5 2.4).4 | :8 0.6{pm} 0.6{pm} 0.6{pm} 0.6{pm} (3.6 5.5 5.4).4 (5.6 7.5 7.4).4 |
:8 0.6{pm} 0.6{pm} 0.6{pm} 0.6{pm} (0.6 2.5 2.4).4 (0.6 2.5 2.4).4 | :8 0.6{pm} 0.6{pm} 0.6{pm} 0.6{pm} (5.6 7.5 7.4).4 (3.6 5.5 5.4).4`,
  },
  {
    id: 'lesson-major-scale',
    category: 'Theory',
    level: 'Intermediate',
    palette: { base: '#f2eee6', accent: '#7c1c2b' },
    genre: 'classical',
    title: 'The major scale and its formula',
    summary: 'Whole, whole, half, whole, whole, whole, half.',
    body: [
      'Every major scale follows the same pattern of steps: whole, whole, half, whole, whole, whole, half. A whole step is two frets, a half step is one fret.',
      'Starting from G (3rd fret, low E string) the pattern gives G A B C D E F♯ G. The F♯ is needed to keep a whole step between E and F♯ and a half step between F♯ and G.',
      'The notes of a scale are numbered from 1 to 7. Chords, intervals and the other scales in Lectern are all described against these numbers, so it is worth learning to hear where 1 (the root) is.',
    ],
    tex: `\\title "The major scale and its formula"
\\tempo 80
\\track ("Guitar") { instrument acousticguitarsteel }
.
:8 3.6 5.6 2.5 3.5 5.5 2.4 4.4 5.4 | 5.4 4.4 2.4 5.5 3.5 2.5 5.6 3.6 | 3.6.1`,
  },
  {
    id: 'lesson-natural-minor',
    category: 'Scales',
    level: 'Intermediate',
    palette: { base: '#1d1813', accent: '#c07a2c' },
    genre: 'doom',
    title: 'Natural minor in E',
    summary: 'Two octaves in open position, with the formula that makes it minor.',
    body: [
      'The natural minor scale steps are whole, half, whole, whole, half, whole, whole. In E that gives E F♯ G A B C D E.',
      'Compared with E major it has a lowered 3rd (G instead of G♯), 6th (C instead of C♯) and 7th (D instead of D♯). The lowered 3rd is what makes it sound minor.',
      'This version uses open strings, so you can let notes ring into each other. Play it slowly and listen for the half steps between F♯ and G and between B and C.',
    ],
    tex: `\\title "Natural minor in E"
\\tempo 80
\\track ("Guitar") { instrument electricguitarclean }
.
:8 0.6 2.6 3.6 0.5 2.5 3.5 0.4 2.4 | 4.4 0.3 2.3 0.2 1.2 3.2 0.1.4 | :8 3.2 1.2 0.2 2.3 0.3 4.4 2.4 0.4 | 3.5 2.5 0.5 3.6 2.6 0.6.4{d}`,
  },
  {
    id: 'lesson-triads',
    category: 'Theory',
    level: 'Intermediate',
    palette: { base: '#fce6ee', accent: '#de1474' },
    genre: 'pop',
    title: 'Major and minor triads',
    summary: 'Three notes that build every basic chord.',
    body: [
      'A triad is a root, a third and a fifth stacked together. A major triad has a major third (4 half steps) above the root; a minor triad has a minor third (3 half steps). Both have a perfect fifth (7 half steps).',
      'C major is C E G. A minor is A C E. G major is G B D. E minor is E G B. Notice that C major and A minor share two notes, and so do G major and E minor.',
      'Play each chord one note at a time (an arpeggio) so you can hear the third. That single note decides whether the chord sounds bright or dark.',
    ],
    tex: `\\title "Major and minor triads"
\\tempo 90
\\track ("Guitar") { instrument acousticguitarsteel }
.
:8 3.5 2.4 0.3 1.2 0.1 1.2 0.3 2.4 | 0.5 2.4 2.3 1.2 0.1 1.2 2.3 2.4 | 3.6 2.5 0.4 0.3 0.2 3.1 0.2 0.3 | 0.6 2.5 2.4 0.3 0.2 0.1 0.2 0.3`,
  },
  {
    id: 'lesson-bends-vibrato',
    category: 'Technique',
    level: 'Intermediate',
    palette: { base: '#2a1b12', accent: '#d9a24a' },
    genre: 'blues',
    title: 'Bends and vibrato',
    summary: 'Push a note up to pitch, then make it sing.',
    body: [
      'A full bend raises a note by a whole step (two frets). Fret the 7th fret on the G string with your third finger, put your first and second fingers behind it, and push the string up until it sounds like the 9th fret.',
      'Each bend in this exercise is followed by the target note fretted normally, so you can check your pitch. If the bend sounds lower, push further; most players under-bend at first.',
      'Vibrato is a small, steady bend and release repeated in time. Move from the wrist, not the fingers, and keep it even.',
    ],
    tex: `\\title "Bends and vibrato"
\\tempo 70
\\track ("Guitar") { instrument overdrivenguitar }
.
:2 7.3{b (0 4)} 9.3{v} | 8.2{b (0 4)} 10.2{v} | :4 7.3{b (0 4)} 9.3 8.2{b (0 4)} 10.2 | 7.3.1{v}`,
  },
  {
    id: 'lesson-spider-walk',
    category: 'Warm-up',
    level: 'Intermediate',
    palette: { base: '#efeadf', accent: '#1f5c3a' },
    title: 'Spider walk across the strings',
    summary: 'Finger independence: two fingers move while two stay put.',
    body: [
      'Place fingers 1 and 3 on frets 5 and 7 of neighbouring strings, then fingers 2 and 4 on frets 6 and 8, crossing one string at a time. Each finger stays down until it has to move.',
      'The goal is control, not speed. If a finger lifts too early or lands late, slow the tempo down with the speed control.',
      'Stop if anything hurts. A warm-up should feel loose afterwards, not tired.',
    ],
    tex: `\\title "Spider walk across the strings"
\\tempo 60
\\track ("Guitar") { instrument electricguitarclean }
.
:16 5.6 7.5 6.6 8.5 5.5 7.4 6.5 8.4 5.4 7.3 6.4 8.3 5.3 7.2 6.3 8.2 |
5.2 7.1 6.2 8.1 8.1 6.2 7.1 5.2 8.2 6.3 7.2 5.3 8.3 6.4 7.3 5.4 |
8.4 6.5 7.4 5.5 8.5 6.6 7.5 5.6 5.6.2`,
  },
  {
    id: 'lesson-harmonic-minor',
    category: 'Scales',
    level: 'Advanced',
    palette: { base: '#0e0e0e', accent: '#d9d3c7' },
    genre: 'blackmetal',
    title: 'Harmonic minor in E',
    summary: 'The raised seventh behind neoclassical and black metal lines.',
    body: [
      'Harmonic minor is natural minor with the 7th note raised by a half step. In E that turns D into D♯: E F♯ G A B C D♯ E.',
      'The gap between C and D♯ is three half steps, an augmented second. That wide step is what gives the scale its tense, old-world sound, and why it turns up so often in neoclassical and black metal.',
      'The D♯ pulls strongly back to E. Play the scale slowly first and let the last E ring so you hear the pull resolve.',
    ],
    tex: `\\title "Harmonic minor in E"
\\tempo 80
\\track ("Guitar") { instrument distortionguitar }
.
:8 0.6 2.6 3.6 0.5 2.5 3.5 1.4 2.4 | 4.4 0.3 2.3 0.2 1.2 4.2 0.1.4 | :8 4.2 1.2 0.2 2.3 0.3 4.4 2.4 1.4 | 3.5 2.5 0.5 3.6 2.6 0.6.4{d}`,
  },
  {
    id: 'lesson-alternate-bursts',
    category: 'Technique',
    level: 'Advanced',
    palette: { base: '#1a1e27', accent: '#ff5a1f' },
    genre: 'rock',
    title: 'Alternate picking in fours',
    summary: 'Sixteenth-note sequences through E minor pentatonic.',
    body: [
      'A sequence repeats a small pattern while moving through a scale. Here each group of four notes starts one scale step lower than the last, running down E minor pentatonic in 12th position.',
      'Pick strictly down, up, down, up. Crossing strings on an up-stroke is the hard part; keep the pick close to the strings and move from the wrist.',
      'Start at 60% speed with the speed trainer and the loop on, and let it raise the tempo for you.',
    ],
    tex: `\\title "Alternate picking in fours"
\\tempo 120
\\track ("Guitar") { instrument overdrivenguitar }
.
:16 15.1 12.1 15.2 12.2 12.1 15.2 12.2 14.3 15.2 12.2 14.3 12.3 12.2 14.3 12.3 14.4 |
14.3 12.3 14.4 12.4 12.3 14.4 12.4 14.5 14.4 12.4 14.5 12.5 12.4 14.5 12.5 15.6 | 12.6.1`,
  },
  {
    id: 'lesson-gallop',
    category: 'Rhythm',
    level: 'Advanced',
    palette: { base: '#151515', accent: '#d01c2a' },
    genre: 'metal',
    title: 'The gallop',
    summary: 'One eighth and two sixteenths, over and over, without rushing.',
    body: [
      'The gallop rhythm is an eighth note followed by two sixteenth notes, repeated on every beat. Count it as "one, and-a, two, and-a".',
      'Pick it down, down-up, or down-up-down if you prefer constant motion. The common mistake is rushing the two short notes; they should land exactly on "and" and "a".',
      'Palm mute the low E and let the chord on beat four ring. Loop one bar at a slow tempo before trying the whole riff.',
    ],
    tex: `\\title "The gallop"
\\tempo 110
\\track ("Guitar") { instrument distortionguitar }
.
:8 0.6{pm} :16 0.6{pm} 0.6{pm} :8 0.6{pm} :16 0.6{pm} 0.6{pm} :8 0.6{pm} :16 0.6{pm} 0.6{pm} :4 (0.6 2.5 2.4) |
:8 0.6{pm} :16 0.6{pm} 0.6{pm} :8 0.6{pm} :16 0.6{pm} 0.6{pm} :8 0.6{pm} :16 0.6{pm} 0.6{pm} :4 (3.6 5.5 5.4) |
:8 0.6{pm} :16 0.6{pm} 0.6{pm} :8 0.6{pm} :16 0.6{pm} 0.6{pm} :8 0.6{pm} :16 0.6{pm} 0.6{pm} :4 (5.6 7.5 7.4) |
:8 0.6{pm} :16 0.6{pm} 0.6{pm} :8 0.6{pm} :16 0.6{pm} 0.6{pm} :2 (0.6 2.5 2.4)`,
  },
];
