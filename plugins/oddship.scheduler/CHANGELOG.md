# Changelog

## [0.2.0]

First public release candidate for `oddship.scheduler`. Install on a fresh instance. Scheduler will not adopt a different plugin’s data or permissions.

- Schedule a message once, at fixed intervals or by calendar in an IANA time zone. Preview upcoming times and choose how to handle a busy session.
- Trigger a message when a trusted local check changes, or wait for readiness until a deadline.
- Manage personal and agent schedules from the app, project sidebar and session panel. Inspect delivery history and confirm deletions.
- Pause on archive by default. Continuing in a new private session requires advance authorization and a second confirmation.
- Store schedules and recent attempts in SQLite. Resume after restart and run up to four independent checks at a time.
