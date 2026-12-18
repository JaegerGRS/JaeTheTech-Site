/* ═══════════════════════════════════════════════════════════
   JaeTheTech — Channel config
   Change channel handles and URLs here only. Every link and the
   Twitch players/chat on the site read from this object.
   ═══════════════════════════════════════════════════════════ */
window.JTT_CONFIG = {
  /* Main gaming channel: featured player + chat on gaming.html */
  gaming: {
    name:        'JaeTheTechGaming',
    twitchChannel:  'jaethetechgaming',
    twitchUrl:      'https://www.twitch.tv/jaethetechgaming',
    twitchSchedule: 'https://www.twitch.tv/jaethetechgaming/schedule'
  },

  /* Grey Signal: its own site (links only; its player is not embedded here) */
  shooters: {
    name:        'Grey Signal',
    siteUrl:        'https://greysignal.uk',
    twitchChannel:  'grey_signal',
    twitchUrl:      'https://www.twitch.tv/grey_signal',
    twitchSchedule: 'https://www.twitch.tv/grey_signal/schedule',
    youtubeUrl:     'https://www.youtube.com/@Grey_Signal'
  },

  /* Domains allowed to embed Twitch (the Twitch `parent` parameter).
     The current hostname is added automatically at runtime. */
  embedParents: ['jaethetech.com', 'localhost'],

  /* GitHub */
  githubUser:       'JaeTheTech',
  githubProfileUrl: 'https://github.com/JaeTheTech',
  githubPersonalAiUrl: 'https://github.com/JaegerGRS/JAE'
};
