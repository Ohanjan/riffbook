// Starter songs (public domain, shown in the library) and the first exercises (shown in Lectern, with js/lessons.js).
window.RB_STARTER = [
  {
    id: 'starter-ode-to-joy',
    genre: 'classical',
    palette: { base: '#002fa7', accent: null },
    title: 'Ode to Joy',
    artist: 'Ludwig van Beethoven',
    note: 'Public domain. Melody from the Ninth Symphony (1824), arranged for guitar in first position.',
    level: 'Beginner',
    tex: `\\title "Ode to Joy"
\\artist "Ludwig van Beethoven"
\\tempo 100
\\track ("Guitar") { instrument acousticguitarnylon }
.
:4 0.1 0.1 1.1 3.1 | 3.1 1.1 0.1 3.2 | 1.2 1.2 3.2 0.1 | 0.1.4{d} 3.2.8 3.2.2 |
0.1.4 0.1 1.1 3.1 | 3.1 1.1 0.1 3.2 | 1.2 1.2 3.2 0.1 | 3.2.4{d} 1.2.8 1.2.2 |
3.2.4 3.2 0.1 1.2 | 3.2 0.1.8 1.1 0.1.4 1.2 | 3.2 0.1.8 1.1 0.1.4 3.2 | 1.2 3.2 0.3.2 |
0.1.4 0.1 1.1 3.1 | 3.1 1.1 0.1 3.2 | 1.2 1.2 3.2 0.1 | 3.2.4{d} 1.2.8 1.2.2`,
  },
  {
    id: 'starter-greensleeves',
    genre: 'folk',
    palette: { base: '#1f5c3a', accent: null },
    title: 'Greensleeves',
    artist: 'Traditional',
    note: 'Public domain. English folk tune from the 16th century, melody in A minor.',
    level: 'Beginner',
    tex: `\\title "Greensleeves"
\\artist "Traditional"
\\tempo 110
\\track ("Guitar") { instrument acousticguitarnylon }
\\ts (3 4)
.
r.4 r.4 2.3.4 | 1.2.2 3.2.4 | 0.1.4{d} 1.1.8 0.1.4 | 3.2.2 0.2.4 |
0.3.4{d} 2.3.8 0.2.4 | 1.2.2 2.3.4 | 2.3.4{d} 1.3.8 2.3.4 | 0.2.2 1.3.4 |
2.4.2 2.3.4 | 1.2.2 3.2.4 | 0.1.4{d} 1.1.8 0.1.4 | 3.2.2 0.2.4 |
0.3.4{d} 2.3.8 0.2.4 | 1.2.4{d} 0.2.8 2.3.4 | 1.3.4{d} 4.4.8 1.3.4 | 2.3.2{d}`,
  },
  {
    id: 'starter-tremolo-study',
    genre: 'blackmetal', lesson: true, category: 'Technique',
    palette: { base: '#141414', accent: null },
    title: 'Tremolo study in E minor',
    artist: 'Exercise',
    note: 'Written for this site. Sixteenth-note tremolo over power chords. Start slow and keep the picking even.',
    level: 'Intermediate',
    tex: `\\title "Tremolo study in E minor"
\\artist "Exercise"
\\tempo 140
\\track ("Lead") { instrument distortionguitar }
.
:16 8.2 * 16 | 5.2 * 16 | 3.2 * 16 | 7.2 * 16 |
8.2 * 8 10.2 * 8 | 8.2 * 8 7.2 * 8 | 5.2 * 8 3.2 * 8 | 7.2 * 16
\\track ("Rhythm") { instrument overdrivenguitar }
.
:16 (0.6 2.5) * 16 | (3.5 5.4) * 16 | (3.6 5.5) * 16 | (5.5 7.4) * 16 |
(0.6 2.5) * 16 | (3.5 5.4) * 16 | (3.6 5.5) * 16 | (5.5 7.4) * 16`,
  },
  {
    id: 'starter-chord-changes',
    lesson: true, category: 'Chords',
    palette: { base: '#ff4f00', accent: null },
    title: 'Open chord changes',
    artist: 'Exercise',
    note: 'Written for this site. Em, C, G and D, one bar each. Change on the last beat without stopping.',
    level: 'Beginner',
    tex: `\\title "Open chord changes"
\\artist "Exercise"
\\tempo 80
\\track ("Guitar") { instrument acousticguitarsteel }
.
:4 (0.1 0.2 0.3 2.4 2.5 0.6) * 4 | (0.1 1.2 0.3 2.4 3.5) * 4 | (3.1 0.2 0.3 0.4 2.5 3.6) * 4 | (2.1 3.2 2.3 0.4) * 4 |
(0.1 0.2 0.3 2.4 2.5 0.6) * 4 | (0.1 1.2 0.3 2.4 3.5) * 4 | (3.1 0.2 0.3 0.4 2.5 3.6) * 4 | (2.1 3.2 2.3 0.4).1`,
  },
  {
    id: 'starter-chromatic',
    lesson: true, category: 'Warm-up',
    palette: { base: '#f4c300', accent: null },
    title: 'Chromatic warm-up 1-2-3-4',
    artist: 'Exercise',
    note: 'Written for this site. One finger per fret, up the neck and back. Use alternate picking.',
    level: 'Beginner',
    tex: `\\title "Chromatic warm-up 1-2-3-4"
\\artist "Exercise"
\\tempo 90
\\track ("Guitar") { instrument electricguitarclean }
.
:8 1.6 2.6 3.6 4.6 1.5 2.5 3.5 4.5 | 1.4 2.4 3.4 4.4 1.3 2.3 3.3 4.3 | 1.2 2.2 3.2 4.2 1.1 2.1 3.1 4.1 |
2.1 3.1 4.1 5.1 2.2 3.2 4.2 5.2 | 2.3 3.3 4.3 5.3 2.4 3.4 4.4 5.4 | 2.5 3.5 4.5 5.5 2.6 3.6 4.6 5.6`,
  },
  {
    id: 'starter-drop-d-riff',
    genre: 'metal', lesson: true, category: 'Rhythm',
    palette: { base: '#7a1212', accent: null },
    title: 'Drop D riff',
    artist: 'Exercise',
    note: 'Written for this site. Tune the low E down to D. Palm-mute the open D and let the chords ring.',
    level: 'Intermediate',
    tex: `\\title "Drop D riff"
\\artist "Exercise"
\\tempo 120
\\track ("Guitar") { instrument distortionguitar }
\\tuning (E4 B3 G3 D3 A2 D2)
.
:8 0.6 0.6 (0.6 0.5 0.4) 0.6 0.6 (3.6 3.5 3.4) 0.6 (5.6 5.5 5.4) | 0.6 0.6 (0.6 0.5 0.4) 0.6 (7.6 7.5 7.4).4 (5.6 5.5 5.4).4 |
:8 0.6 0.6 (0.6 0.5 0.4) 0.6 0.6 (3.6 3.5 3.4) 0.6 (5.6 5.5 5.4) | (3.6 3.5 3.4).4 (1.6 1.5 1.4).4 (0.6 0.5 0.4).2`,
  },
];
