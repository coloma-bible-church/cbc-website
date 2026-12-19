-- Takes people's private details out of a copy of the live site's database, for the staging site
-- (docs/OPERATIONS.md, "Staging"). The "Deploy to staging" workflow runs it on the newest nightly dump, restored
-- into a throwaway PostgreSQL on its runner, and copies only the result to the staging site, whose code (any branch
-- being tried out) never sees the rest.
--
--   psql "<a throwaway copy's URL>" -X -v ON_ERROR_STOP=1 -f scripts/staging-sanitize.sql
--
-- All of it in one transaction: if anything fails, nothing changes, and the workflow stops before copying.
--
-- Emptied:
--   - Accounts' sessions (users_sessions), so nobody is signed in.
--   - The activity log (activity): who did what, sign-ins and failed ones included, with the email typed.
--   - Form submissions and the Contact page's messages (messages): what visitors sent, their names and contact
--     details among it.
--   - Voiceprints, which identify people by their voice. The staging site makes them again from the
--     recordings when someone asks for speaker suggestions, as the live site did.
--   - GroupMe posts: announcements to the church's members-only group, which can name people and their news.
--     The staging site can't post to GroupMe, so it has no use for them.
--   - What Payload keeps per account (payload_preferences), who is editing what (payload_locked_documents),
--     its job queue (payload_jobs: scheduled publishing, as the accounts that set it up), and its scratch store
--     (payload_kv). The staging site's own jobs timer starts its queue afresh.
-- Changed:
--   - Accounts (users) keep their names, email addresses and roles, so people sign in to the staging site as
--     themselves, but nothing that signs in: every password's hash and salt becomes 'staging: no password',
--     which no password can match (Payload reads a stored hash as hex, which this isn't, so it has nothing to
--     compare a password's hash with), and reset links, failed sign-ins and locks are cleared. Each person sets a
--     password there with "Forgot password?", which the staging site emails them, the only email it sends
--     (src/email/adapter.ts). The workflow then adds the staging site's two test accounts
--     (scripts/staging-accounts.sh).
--   - Forms' email recipients (forms_emails), so no staff address is in the copy: a To address becomes
--     forms@staging.example.test, Cc and Bcc nothing. A Reply-To or From stays only if it's made of placeholders
--     for a visitor's answers ({{email}}, "{{name}}" <{{email}}>), with no address of its own outside them;
--     otherwise it becomes nothing.
--   - Where the Contact page's messages go (site_settings.contact_form_recipient): forms@staging.example.test.
-- Kept as they are: everything the site shows (pages, sermons and their drafts and versions, speakers, series,
-- recordings' details, media's details, bulletins, hymns, the home, About, Sermons, Resources and Contact pages,
-- the header, footer and site settings), accounts' roles, who confirmed a recording's speaker, the website
-- template's posts, categories, forms, redirects and search until a later migration drops them, the old site's
-- records and the migrations that have run.
--
-- It lists every table the migrations make, as emptied or kept, and every column of accounts, as kept or changed,
-- and stops first if the database has one it doesn't know: a new collection, or a new field on accounts, must be
-- sorted here before the staging site can take a copy (tests/int/stagingSanitize.int.spec.ts checks the lists
-- against src/migrations). A table or column that's newer than the dump (merged since the last nightly backup) is
-- skipped: it has nothing in it yet. Last, it checks that what it took out is gone.
\set ON_ERROR_STOP on
begin;

do $$
declare
  -- Every table the migrations in src/migrations make. Keep these lists sorted, one table a line.
  emptied constant text[] := array[
    'activity',
    'activity_texts',
    'form_submissions',
    'form_submissions_submission_data',
    'groupme_posts',
    'messages',
    'payload_jobs',
    'payload_jobs_log',
    'payload_jobs_stats',
    'payload_kv',
    'payload_locked_documents',
    'payload_locked_documents_rels',
    'payload_preferences',
    'payload_preferences_rels',
    'users_sessions',
    'voiceprints'
  ];
  kept constant text[] := array[
    '_about_page_v',
    '_about_page_v_version_beliefs_articles',
    '_about_page_v_version_services',
    '_about_page_v_version_services_lines',
    '_contact_page_v',
    '_home_page_v',
    '_home_page_v_rels',
    '_home_page_v_version_hero_buttons',
    '_home_page_v_version_what_to_expect_items',
    '_pages_v',
    '_pages_v_blocks_archive',
    '_pages_v_blocks_band',
    '_pages_v_blocks_content',
    '_pages_v_blocks_content_columns',
    '_pages_v_blocks_cta',
    '_pages_v_blocks_cta_links',
    '_pages_v_blocks_form_block',
    '_pages_v_blocks_invitation',
    '_pages_v_blocks_media_block',
    '_pages_v_blocks_page_heading',
    '_pages_v_blocks_photo_and_text',
    '_pages_v_blocks_photo_and_text_buttons',
    '_pages_v_blocks_photo_rows',
    '_pages_v_blocks_photo_rows_rows',
    '_pages_v_blocks_photo_rows_rows_lines',
    '_pages_v_blocks_questions',
    '_pages_v_blocks_questions_items',
    '_pages_v_blocks_text',
    '_pages_v_rels',
    '_pages_v_version_hero_links',
    '_posts_v',
    '_posts_v_rels',
    '_posts_v_version_populated_authors',
    '_resources_page_v',
    '_sermons_page_v',
    '_sermons_v',
    '_sermons_v_numbers',
    '_sermons_v_version_passages',
    'about_page',
    'about_page_beliefs_articles',
    'about_page_services',
    'about_page_services_lines',
    'bulletins',
    'categories',
    'categories_breadcrumbs',
    'contact_page',
    'footer',
    'footer_nav_items',
    'footer_rels',
    'forms',
    'forms_blocks_checkbox',
    'forms_blocks_country',
    'forms_blocks_email',
    'forms_blocks_message',
    'forms_blocks_number',
    'forms_blocks_select',
    'forms_blocks_select_options',
    'forms_blocks_state',
    'forms_blocks_text',
    'forms_blocks_textarea',
    'forms_emails',
    'header',
    'header_nav_items',
    'header_rels',
    'home_page',
    'home_page_hero_buttons',
    'home_page_rels',
    'home_page_what_to_expect_items',
    'hymns',
    'media',
    'old_site_records',
    'pages',
    'pages_blocks_archive',
    'pages_blocks_band',
    'pages_blocks_content',
    'pages_blocks_content_columns',
    'pages_blocks_cta',
    'pages_blocks_cta_links',
    'pages_blocks_form_block',
    'pages_blocks_invitation',
    'pages_blocks_media_block',
    'pages_blocks_page_heading',
    'pages_blocks_photo_and_text',
    'pages_blocks_photo_and_text_buttons',
    'pages_blocks_photo_rows',
    'pages_blocks_photo_rows_rows',
    'pages_blocks_photo_rows_rows_lines',
    'pages_blocks_questions',
    'pages_blocks_questions_items',
    'pages_blocks_text',
    'pages_hero_links',
    'pages_rels',
    'payload_folders',
    'payload_folders_folder_type',
    'payload_migrations',
    'posts',
    'posts_populated_authors',
    'posts_rels',
    'redirects',
    'redirects_rels',
    'resources_page',
    'search',
    'search_categories',
    'search_rels',
    'series',
    'sermon_audio',
    'sermons',
    'sermons_numbers',
    'sermons_page',
    'sermons_passages',
    'site_settings',
    'site_settings_service_times',
    'speakers',
    'users',
    'users_roles'
  ];
  -- Every column of accounts (users): kept as it is, or changed by the update of users below. Accounts have no
  -- API keys (src/collections/Users has no useAPIKey); if they ever do, their columns stop the script here until
  -- they're cleared there too.
  account_kept constant text[] := array[
    'created_at',
    'email',
    'id',
    'name',
    'updated_at'
  ];
  account_changed constant text[] := array[
    'hash',
    'lock_until',
    'login_attempts',
    'reset_password_expiration',
    'reset_password_requested_at',
    'reset_password_token',
    'salt'
  ];
  unknown text;
  t text;
  left_over bigint;
  -- Site settings' "Contact form messages go to", in dumps made since the Contact page's form
  has_recipient constant boolean := exists (
    select from information_schema.columns
    where table_schema = 'public' and table_name = 'site_settings' and column_name = 'contact_form_recipient'
  );
begin
  select string_agg(tablename, ', ' order by tablename) into unknown
  from pg_tables
  where schemaname = 'public' and tablename::text <> all (emptied || kept);
  if unknown is not null then
    raise exception 'scripts/staging-sanitize.sql doesn''t know the table(s) %: decide whether each holds people''s details, and add it to the emptied or kept list there', unknown;
  end if;
  select string_agg(column_name::text, ', ' order by column_name) into unknown
  from information_schema.columns
  where table_schema = 'public' and table_name = 'users' and column_name::text <> all (account_kept || account_changed);
  if unknown is not null then
    raise exception 'scripts/staging-sanitize.sql doesn''t know the account column(s) %: decide whether each signs in or is private, and add it to account_kept, or to account_changed and the update of users there', unknown;
  end if;

  -- Emptied
  foreach t in array emptied loop
    if to_regclass(format('public.%I', t)) is not null then
      execute format('delete from public.%I', t);
    end if;
  end loop;

  -- Changed. Accounts keep their names, email addresses and roles, with nothing that signs in.
  update users set
    hash = 'staging: no password',
    salt = 'staging: no password',
    reset_password_token = null,
    reset_password_expiration = null,
    reset_password_requested_at = null,
    login_attempts = 0,
    lock_until = null;

  -- A value with an @ left once its placeholders are taken out names an address of its own. Only while the
  -- template's form tables are there: a later migration drops them, and a database made from today's
  -- collections (the tests') never had them.
  if to_regclass('public.forms_emails') is not null then
  update forms_emails
  set
    email_to = case when nullif(trim(email_to), '') is null then email_to else 'forms@staging.example.test' end,
    cc = null,
    bcc = null,
    reply_to = case
      when reply_to like '%{{%}}%' and regexp_replace(reply_to, '\{\{[^}]*\}\}', '', 'g') not like '%@%' then reply_to
    end,
    email_from = case
      when email_from like '%{{%}}%' and regexp_replace(email_from, '\{\{[^}]*\}\}', '', 'g') not like '%@%'
        then email_from
    end;
  end if;
  if has_recipient then
    execute 'update site_settings set contact_form_recipient = $1' using 'forms@staging.example.test';
  end if;

  -- Checked
  foreach t in array emptied loop
    if to_regclass(format('public.%I', t)) is not null then
      execute format('select count(*) from public.%I', t) into left_over;
      if left_over > 0 then
        raise exception '% still has % row(s)', t, left_over;
      end if;
    end if;
  end loop;

  select count(*) into left_over from users
  where hash is distinct from 'staging: no password' or salt is distinct from 'staging: no password'
    or reset_password_token is not null or reset_password_expiration is not null
    or reset_password_requested_at is not null or login_attempts is distinct from 0 or lock_until is not null;
  if left_over > 0 then
    raise exception 'users still has % account(s) with a password, reset link, failed sign-ins or a lock', left_over;
  end if;

  if to_regclass('public.forms_emails') is not null then
  select count(*) into left_over from forms_emails
  where cc is not null or bcc is not null
    or (nullif(trim(email_to), '') is not null and email_to <> 'forms@staging.example.test')
    or regexp_replace(coalesce(reply_to, ''), '\{\{[^}]*\}\}', '', 'g') like '%@%'
    or regexp_replace(coalesce(email_from, ''), '\{\{[^}]*\}\}', '', 'g') like '%@%';
  if left_over > 0 then
    raise exception 'forms_emails still has % fixed address(es)', left_over;
  end if;
  end if;

  if has_recipient then
    execute 'select count(*) from site_settings where contact_form_recipient is distinct from $1'
      into left_over using 'forms@staging.example.test';
    if left_over > 0 then
      raise exception 'site_settings still says where the Contact page''s messages go';
    end if;
  end if;
end
$$;

commit;
