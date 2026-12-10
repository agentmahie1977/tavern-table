<?php
/* Tavern Table settings. Copy this file to config.php (same folder) and
   change what you need. Without a config.php these defaults are used. */
return array(
  // Everyone makes their own account (name + password). The first account
  // made becomes the table owner and a DM. Recommended: leave this on.
  'accounts' => true,

  // Optional: people need this code to make an account. Set it before you
  // share the address, then tell your friends the code. '' = no code.
  'invite_code' => '',

  // Only when 'accounts' is false: one shared table password ('' = anyone can join).
  'password' => '',

  // Where the table is saved. The default is the tt-data folder next to api.php
  // (protected by its own .htaccess). Safer, if your host lets you: a folder
  // outside public_html, e.g. '/home/YOURUSER/tavern-data'.
  'data_dir' => __DIR__ . '/tt-data',

  // Only if your site sits behind a proxy you control that sets
  // X-Forwarded-For / X-Forwarded-Proto. Most shared hosts: leave false.
  'trust_proxy' => false,

  // How often pages ask for news, in milliseconds.
  'poll_fast' => 600,     // while things are happening
  'poll_slow' => 1500,    // when it's quiet
  'poll_hidden' => 6000,  // while the tab is in the background
  // Seconds one request may wait for news before answering. 0 is safest on
  // shared hosting; a host that allows long requests can use 8.
  'poll_wait' => 0,

  'max_peers' => 40,      // open pages at once, all campaigns together
);
