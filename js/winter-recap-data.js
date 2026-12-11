// LACMS Winter Social 2026: the facts the post-event portal shows, saved after the week was over.
//
// Once "over" is true and the social has finished, winter-social.html turns into a look-back: the treasure hunt
// winner, where the six stops really were, the winners of every game on the night, the charities and the feedback
// form. Anything the database still has (game winners, hunt numbers, the photo album) is used as well, so this file
// is the safety net: the page keeps telling the story after the committee runs "Tidy up" or the old data is cleared.
//
// To correct something, edit it here and push. Leave a value as null to let the database fill it in.
// To put the live portal back (for a re-run or a test), set "over" to false.
window.WS_RECAP = {
  over: true,
  title: 'The LACMS Winter Social 2026',
  dates: 'Mon 7 to Wed 9 December 2026',

  // The Winter Treasure Hunt (Tuesday 8 December)
  hunt: {
    winner: 'Sam',                     // first name only, as announced on Instagram
    winnerCourse: null,                // e.g. 'Medicine'. null = use the database, or leave it out
    prize: '£25 Amazon gift card',
    hunters: null,                     // how many took part. null = use the database
    // The six stops in the order the scrolls went round, and where the gift card was hidden.
    // Safe to show now the hunt is over. The riddles themselves stay private.
    stops: [
      { icon: '🩺', place: 'Medical School', spot: 'by the printer, where the lecture notes queue' },
      { icon: '🌉', place: 'Arts Bridge', spot: 'the first noticeboard' },
      { icon: '🛗', place: 'Alfred Tennyson Building', spot: 'the lift' },
      { icon: '🦉', place: 'Minerva Building', spot: 'the booth in the dining room' },
      { icon: '📚', place: 'Main Library', spot: 'second floor, by the new computers' },
      { icon: '🎯', place: 'The Towers', spot: 'upstairs, by the darts' }
    ],
    treasure: { icon: '🎁', place: 'Medical School, fourth floor', spot: 'tucked under the side desks' }
  },

  // The night itself (Wednesday 9 December, LMS0008)
  night: {
    venue: 'LMS0008, Ross Lucas Medical Sciences Building',
    time: '6.30pm to 9.30pm',
    giveaway: '£100 Tension Twisted Realities gift card',
    // Winners of the games. The database is used first; these fill any gaps (or stand in once it's cleared).
    // e.g. { key: 'karaoke', winner: 'Name', sub: 'Medicine, Year 2', runnerUp: 'Name' }
    games: []
  },

  // Money and food raised. Leave null until the totals are confirmed; the page then just doesn't show a number.
  raised: { sickleCell: null, foodbankItems: null },

  // The site_events slug of the Winter Social's photo album (Events page -> Add photos). null = find it by name.
  albumSlug: null
};
