// @vitest-environment node
// What the deploys give each copy of the site, read from the files themselves
import { readFileSync } from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../', import.meta.url))
const read = (file: string) => readFileSync(path.join(root, file), 'utf8')

const bicep = read('main.bicep')
const bicepParams = read('main.bicepparam')
const deploy = read('.github/workflows/deploy.yml')
const staging = read('.github/workflows/deploy-staging.yml')
const drill = read('.github/workflows/restore-drill.yml')
const assemble = read('scripts/assemble-release.sh')
const copyFfmpeg = read('scripts/copy-ffmpeg.sh')

// A workflow's step names, in order
const steps = (workflow: string) =>
  [...workflow.matchAll(/^\s+- name: (.+)$/gm)].map(([, name]) => name.trim())

describe('the calendar’s API key', () => {
  it('is a secure parameter that only the staging site’s settings get', () => {
    expect(bicep).toMatch(
      /@secure\(\)\n@description\([^\n]*\)\nparam googleCalendarApiKey string = ''/,
    )
    expect(bicep).toContain("GOOGLE_CALENDAR_API_KEY: staging ? googleCalendarApiKey : ''")
    // The staging site gets the calendar's id only with the key, so without it nothing changes
    expect(bicep).toContain(
      "GOOGLE_CALENDAR_ID: staging && empty(googleCalendarApiKey) ? '' : googleCalendarId",
    )
  })

  it('is never given to the live site', () => {
    expect(bicepParams).not.toContain('googleCalendarApiKey')
    expect(deploy).not.toContain('CALENDAR_API_KEY')
  })

  it('reaches the staging deploy from its environment secret, in the parameters file, never on a command line', () => {
    expect(staging).toContain('CALENDAR_API_KEY: ${{ secrets.STAGING_GOOGLE_CALENDAR_API_KEY }}')
    expect(staging).toContain('googleCalendarApiKey: {value: (env.CALENDAR_API_KEY // "")}')
    expect(staging).not.toMatch(/googleCalendarApiKey=/)
    expect(staging).not.toMatch(/echo[^\n]*\$CALENDAR_API_KEY/)
  })
})

describe('the recordings’ storage account', () => {
  it('lets the site’s own pages, and no others, upload recordings and read them', () => {
    const [, account] = bicep.split("resource audioStorage 'Microsoft.Storage/storageAccounts")
    const [rules] = /corsRules: \[[\s\S]*?\n {8}\]/.exec(account)!
    expect(rules.match(/allowedOrigins/g)).toHaveLength(1)
    expect(rules).toContain(
      "allowedOrigins: union(['https://${appService.properties.defaultHostName}'], empty(siteUrl) ? [] : [siteUrl])",
    )
    expect(rules).toContain("allowedMethods: ['GET', 'PUT', 'OPTIONS']")
    expect(rules).toContain("allowedHeaders: ['content-type', 'x-ms-blob-type']")
  })
})

describe('after a deploy', () => {
  it.each([
    ['deploy.yml', deploy],
    ['deploy-staging.yml', staging],
  ])('%s warms up the main pages once the smoke test has passed', (_, workflow) => {
    const names = steps(workflow)
    expect(names.indexOf('Smoke test')).toBeGreaterThan(0)
    expect(names.indexOf('Warm up the main pages')).toBeGreaterThan(names.indexOf('Smoke test'))
    expect(workflow).toContain(
      'continue-on-error: true\n        timeout-minutes: 5\n        run: bash scripts/warm-site.sh "$SITE"',
    )
  })

  it('keeps the live site’s new build to roll back to before warming it up', () => {
    const names = steps(deploy)
    expect(names.indexOf('Warm up the main pages')).toBe(
      names.indexOf('Keep this build to roll back to') + 1,
    )
  })

  it('tests the warm-up with the other deploy scripts', () => {
    expect(deploy).toContain('run: bash scripts/test-warm-site.sh')
  })
})

describe('FFmpeg', () => {
  it('comes from one wheel on PyPI, checked by SHA-256 before it’s unpacked', () => {
    expect(copyFfmpeg).toMatch(
      /^url=https:\/\/files\.pythonhosted\.org\/packages\/\S+\/imageio_ffmpeg-[\d.]+-\S+x86_64\.whl$/m,
    )
    expect(copyFfmpeg).toMatch(/^sha256=[0-9a-f]{64}$/m)
    const checked = copyFfmpeg.indexOf('| sha256sum -c')
    expect(checked).toBeGreaterThan(0)
    expect(copyFfmpeg.indexOf('unzip -p')).toBeGreaterThan(checked)
  })

  it('goes into every release, assembled the same way by all three workflows', () => {
    expect(assemble).toContain(
      'if [ -f scripts/copy-ffmpeg.sh ]; then bash scripts/copy-ffmpeg.sh "$R"; fi',
    )
    expect(deploy).toContain('bash scripts/assemble-release.sh "$RUNNER_TEMP/release"')
    expect(staging).toContain('assemble=scripts/assemble-release.sh')
    expect(drill).toContain('bash scripts/assemble-release.sh "$R"')
    expect(drill).not.toContain('copy-voice-runtime.sh')
  })

  it('is fetched for the tests on every pull request', () => {
    const names = steps(deploy)
    expect(names.indexOf('Fetch FFmpeg')).toBe(names.indexOf('Tests') - 1)
    expect(deploy).toContain('run: bash scripts/copy-ffmpeg.sh "$RUNNER_TEMP/release-tools"')
    expect(deploy).toContain('FFMPEG_PATH: ${{ runner.temp }}/release-tools/bin/ffmpeg')
  })
})

describe('the files a database names', () => {
  it.each([
    ['deploy-staging.yml', staging],
    ['restore-drill.yml', drill],
  ])('%s counts a recording’s cleaned-up copy among them', (_, workflow) => {
    expect(workflow).toMatch(/files\(\) \{[\s\S]{0,300}\(\.cleaned_file \/\/ empty\)"\n\s+\}/)
  })
})
