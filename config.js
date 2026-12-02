/* ==========================================================================
   HUMS website — PUBLIC configuration (safe to publish)

   • supabaseUrl / supabaseKey are the project's PUBLIC "publishable" (anon)
     values from Supabase → Project Settings → API. They are designed to be
     visible in the browser; the database's Row Level Security rules decide
     what they can do (read public content, send a contact message).
   • NEVER put the service_role key, a "secret" key, or a database password /
     postgresql:// connection string in this file or any other website file.

   Both the public pages (script.js) and the dashboard (admin.js) read this
   file, so the whole site always talks to ONE Supabase project.
   ========================================================================== */
window.HUMS_CONFIG = Object.freeze({
  supabaseUrl: 'https://kuauxjiblcvmkzmpwwam.supabase.co',
  supabaseKey: 'sb_publishable_-bQkDiut6eZ5BD4RI5Vrag_XCjaaCL-',

  // Storage bucket for images uploaded from the dashboard (created by website_upgrade_migration.sql)
  mediaBucket: 'site-media',
});

// Lets the stylesheet know JavaScript is running (enables scroll-reveal animations).
document.documentElement.classList.add('js');
