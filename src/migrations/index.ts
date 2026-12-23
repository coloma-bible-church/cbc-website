import * as migration_20261102_023535_initial from './20261102_023535_initial'
import * as migration_20261102_122035_users_name_required from './20261102_122035_users_name_required'
import * as migration_20261211_122634_unique_ids from './20261211_122634_unique_ids'
import * as migration_20261212_003914_site_settings from './20261212_003914_site_settings'
import * as migration_20261212_050601_bulletins from './20261212_050601_bulletins'
import * as migration_20261212_053826_home_page_and_hymns from './20261212_053826_home_page_and_hymns'
import * as migration_20261212_063954_about_and_resources_pages from './20261212_063954_about_and_resources_pages'
import * as migration_20261212_073049_contact_page from './20261212_073049_contact_page'
import * as migration_20261215_001546_contact_messages from './20261215_001546_contact_messages'
import * as migration_20261215_014230_bulletin_previews from './20261215_014230_bulletin_previews'
import * as migration_20261217_042433_sermons_page from './20261217_042433_sermons_page'
import * as migration_20261217_053325_about_services_from_settings from './20261217_053325_about_services_from_settings'
import * as migration_20261217_055430_pages_blocks from './20261217_055430_pages_blocks'
import * as migration_20261218_225820_calendar_refresh from './20261218_225820_calendar_refresh'
import * as migration_20261219_033128_composable_roles from './20261219_033128_composable_roles'
import * as migration_20261219_033138_editors_keep_their_access from './20261219_033138_editors_keep_their_access'
import * as migration_20261219_043229_drop_template_tables from './20261219_043229_drop_template_tables'
import * as migration_20261219_082651_contact_heading_default from './20261219_082651_contact_heading_default'
import * as migration_20261219_082723_media_bulletin_preview from './20261219_082723_media_bulletin_preview'
import * as migration_20261219_132542_media_copy_widths from './20261219_132542_media_copy_widths'
import * as migration_20261219_132856_about_service_names from './20261219_132856_about_service_names'
import * as migration_20261219_165434_tidy_empty_page_drafts from './20261219_165434_tidy_empty_page_drafts'
import * as migration_20261219_165501 from './20261219_165501'
import * as migration_20261219_165847_drop_unused_data from './20261219_165847_drop_unused_data'
import * as migration_20261219_204445_about_services_from_calendar from './20261219_204445_about_services_from_calendar'
import * as migration_20261219_221957_retire_site_service_times from './20261219_221957_retire_site_service_times'
import * as migration_20261219_232234_drop_leftover_columns from './20261219_232234_drop_leftover_columns'
import * as migration_20261222_181213_sermon_sound from './20261222_181213_sermon_sound'
import * as migration_20261223_035654_sound_without_noise_reduction from './20261223_035654_sound_without_noise_reduction'

export const migrations = [
  {
    up: migration_20261102_023535_initial.up,
    down: migration_20261102_023535_initial.down,
    name: '20261102_023535_initial',
  },
  {
    up: migration_20261102_122035_users_name_required.up,
    down: migration_20261102_122035_users_name_required.down,
    name: '20261102_122035_users_name_required',
  },
  {
    up: migration_20261211_122634_unique_ids.up,
    down: migration_20261211_122634_unique_ids.down,
    name: '20261211_122634_unique_ids',
  },
  {
    up: migration_20261212_003914_site_settings.up,
    down: migration_20261212_003914_site_settings.down,
    name: '20261212_003914_site_settings',
  },
  {
    up: migration_20261212_050601_bulletins.up,
    down: migration_20261212_050601_bulletins.down,
    name: '20261212_050601_bulletins',
  },
  {
    up: migration_20261212_053826_home_page_and_hymns.up,
    down: migration_20261212_053826_home_page_and_hymns.down,
    name: '20261212_053826_home_page_and_hymns',
  },
  {
    up: migration_20261212_063954_about_and_resources_pages.up,
    down: migration_20261212_063954_about_and_resources_pages.down,
    name: '20261212_063954_about_and_resources_pages',
  },
  {
    up: migration_20261212_073049_contact_page.up,
    down: migration_20261212_073049_contact_page.down,
    name: '20261212_073049_contact_page',
  },
  {
    up: migration_20261215_001546_contact_messages.up,
    down: migration_20261215_001546_contact_messages.down,
    name: '20261215_001546_contact_messages',
  },
  {
    up: migration_20261215_014230_bulletin_previews.up,
    down: migration_20261215_014230_bulletin_previews.down,
    name: '20261215_014230_bulletin_previews',
  },
  {
    up: migration_20261217_042433_sermons_page.up,
    down: migration_20261217_042433_sermons_page.down,
    name: '20261217_042433_sermons_page',
  },
  {
    up: migration_20261217_053325_about_services_from_settings.up,
    down: migration_20261217_053325_about_services_from_settings.down,
    name: '20261217_053325_about_services_from_settings',
  },
  {
    up: migration_20261217_055430_pages_blocks.up,
    down: migration_20261217_055430_pages_blocks.down,
    name: '20261217_055430_pages_blocks',
  },
  {
    up: migration_20261218_225820_calendar_refresh.up,
    down: migration_20261218_225820_calendar_refresh.down,
    name: '20261218_225820_calendar_refresh',
  },
  {
    up: migration_20261219_033128_composable_roles.up,
    down: migration_20261219_033128_composable_roles.down,
    name: '20261219_033128_composable_roles',
  },
  {
    up: migration_20261219_033138_editors_keep_their_access.up,
    down: migration_20261219_033138_editors_keep_their_access.down,
    name: '20261219_033138_editors_keep_their_access',
  },
  {
    up: migration_20261219_043229_drop_template_tables.up,
    down: migration_20261219_043229_drop_template_tables.down,
    name: '20261219_043229_drop_template_tables',
  },
  {
    up: migration_20261219_082651_contact_heading_default.up,
    down: migration_20261219_082651_contact_heading_default.down,
    name: '20261219_082651_contact_heading_default',
  },
  {
    up: migration_20261219_082723_media_bulletin_preview.up,
    down: migration_20261219_082723_media_bulletin_preview.down,
    name: '20261219_082723_media_bulletin_preview',
  },
  {
    up: migration_20261219_132542_media_copy_widths.up,
    down: migration_20261219_132542_media_copy_widths.down,
    name: '20261219_132542_media_copy_widths',
  },
  {
    up: migration_20261219_132856_about_service_names.up,
    down: migration_20261219_132856_about_service_names.down,
    name: '20261219_132856_about_service_names',
  },
  {
    up: migration_20261219_165434_tidy_empty_page_drafts.up,
    down: migration_20261219_165434_tidy_empty_page_drafts.down,
    name: '20261219_165434_tidy_empty_page_drafts',
  },
  {
    up: migration_20261219_165501.up,
    down: migration_20261219_165501.down,
    name: '20261219_165501',
  },
  {
    up: migration_20261219_165847_drop_unused_data.up,
    down: migration_20261219_165847_drop_unused_data.down,
    name: '20261219_165847_drop_unused_data',
  },
  {
    up: migration_20261219_204445_about_services_from_calendar.up,
    down: migration_20261219_204445_about_services_from_calendar.down,
    name: '20261219_204445_about_services_from_calendar',
  },
  {
    up: migration_20261219_221957_retire_site_service_times.up,
    down: migration_20261219_221957_retire_site_service_times.down,
    name: '20261219_221957_retire_site_service_times',
  },
  {
    up: migration_20261219_232234_drop_leftover_columns.up,
    down: migration_20261219_232234_drop_leftover_columns.down,
    name: '20261219_232234_drop_leftover_columns',
  },
  {
    up: migration_20261222_181213_sermon_sound.up,
    down: migration_20261222_181213_sermon_sound.down,
    name: '20261222_181213_sermon_sound',
  },
  {
    up: migration_20261223_035654_sound_without_noise_reduction.up,
    down: migration_20261223_035654_sound_without_noise_reduction.down,
    name: '20261223_035654_sound_without_noise_reduction',
  },
]
