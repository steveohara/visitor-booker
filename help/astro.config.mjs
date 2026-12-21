// Help site for Visit booker, built with Astro + Starlight.
// Served by the main app at /help/ (see server.js), so `base` must match that mount point.
// The compiled output (dist/) is not committed to git -- see README.md in this folder.
import {defineConfig} from 'astro/config';
import starlight from '@astrojs/starlight';
import tourVideo from './scripts/tour-video.mjs';

export default defineConfig({
  site: 'https://visitingtime.org',   // gives every page a canonical address (the site's own, wherever it is reached from)
  base: '/help',
  trailingSlash: 'always',
  integrations: [
    tourVideo(),   // copies docs/video/visit-booker-tour.mp4 into the built site, for the Video link beside the PDF link
    starlight({
      title: 'Visit booker Help',
      description: 'How to book, manage and get reminders for your visits, play word games, and use the Talk board.',
      favicon: '/favicon.svg',
      social: [],
      // No "Edit this page" links -- this isn't a public open-source docs site.
      editLink: { baseUrl: undefined },
      // Puts a "download the whole Help as a PDF" link beside the search box, and a "download the video tour" link beside that
      // (when a video has been recorded). The PDF itself is made by scripts/build-pdf.mjs after `astro build` (`npm run build` does both).
      components: {
        Search: './src/components/SearchWithPdf.astro',
      },
      sidebar: [
        {
          label: 'Getting started',
          items: [
            { label: 'Welcome', slug: 'index' },
            { label: 'Booking a visit', slug: 'booking-a-visit' },
            { label: 'Managing your visits', slug: 'managing-your-visits' },
          ],
        },
        {
          label: 'Accounts & notifications',
          items: [
            { label: 'Accounts and email', slug: 'accounts-and-email' },
            { label: 'SMS reminders', slug: 'sms-reminders' },
            { label: 'Push notifications', slug: 'push-notifications' },
          ],
        },
        {
          label: 'Boards and your information',
          items: [
            { label: 'Finding, joining and making a board', slug: 'boards' },
            { label: 'Running your board', slug: 'running-your-board' },
            { label: 'Your information and leaving', slug: 'your-information' },
            { label: 'Privacy notice', slug: 'privacy' },
          ],
        },
        {
          label: 'Photos',
          items: [
            { label: 'Pictures and memories', slug: 'photos' },
          ],
        },
        {
          label: 'Games',
          items: [
            { label: 'Starting and joining games', slug: 'playing-together' },
            { label: 'Word game', slug: 'word-game' },
            { label: 'Letters and Numbers', slug: 'countdown-games' },
            { label: 'Wordz', slug: 'wordz' },
            { label: 'Annagram', slug: 'annagram' },
            { label: 'Connections', slug: 'connections' },
            { label: 'Wordcross', slug: 'wordcross' },
          ],
        },
        {
          label: 'Talk board',
          items: [
            { label: 'Talk board', slug: 'talk-board' },
            { label: 'Face gestures and head pointer', slug: 'face-gestures' },
          ],
        },
        {
          label: 'For the admin',
          items: [
            { label: 'Admin guide', slug: 'admin-guide' },
            { label: 'Schedule, visits and timetable', slug: 'admin-schedule' },
            { label: 'Schedule settings and board details', slug: 'admin-settings' },
            { label: 'Users and insights', slug: 'admin-users' },
            { label: 'Resets and running the whole site', slug: 'admin-site' },
          ],
        },
      ],
    }),
  ],
});
