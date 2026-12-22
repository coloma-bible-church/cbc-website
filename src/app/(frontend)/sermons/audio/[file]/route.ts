import { BlobSASPermissions, BlobServiceClient, SASProtocol } from '@azure/storage-blob'
import { getPayload } from 'payload'
import config from '@payload-config'

import { audioRedirectURL } from '@/sermons/podcast'
import { fileInUse } from '@/sermons/sound/inUse'

// "<public id>.mp3" or "<public id>.m4a", as made by sermonAudioPath. Public ids are UUIDs.
const AUDIO_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(mp3|m4a)$/i

// Long enough to start a download; a copied link soon stops working
const DOWNLOAD_LINK_MINUTES = 15

const notFound = () => new Response('Not found', { status: 404 })

const redirect = (location: string, cacheControl: string) =>
  new Response(null, {
    status: 302,
    headers: { Location: location, 'Cache-Control': cacheControl },
  })

/**
 * A link that saves the recording instead of playing it: read-only access to that one file for a
 * few minutes, with Azure told to send it as an attachment. Browsers turn a download that
 * redirects to another site into a visit, so the file itself has to ask to be saved.
 */
function downloadURL({
  location,
  containerURL,
  containerName,
  connectionString,
  filename,
}: {
  /** The recording's address in the container, as audioRedirectURL checked it */
  location: string
  containerURL: string
  containerName: string
  connectionString: string
  filename: string
}): Promise<string> {
  const folder = new URL(containerURL).pathname.replace(/\/*$/, '/')
  const blobName = decodeURIComponent(new URL(location).pathname.slice(folder.length))
  const blob = BlobServiceClient.fromConnectionString(connectionString)
    .getContainerClient(containerName)
    .getBlobClient(blobName)
  return blob.generateSasUrl({
    permissions: BlobSASPermissions.parse('r'),
    protocol: SASProtocol.Https,
    expiresOn: new Date(Date.now() + DOWNLOAD_LINK_MINUTES * 60 * 1000),
    // Quoted plain ASCII, which every browser reads the same way
    contentDisposition: `attachment; filename="${filename.replace(/[^\w.-]+/g, '-')}"`,
  })
}

/**
 * Sends listeners and podcast apps on to wherever the recording's file in use is stored: the
 * cleaned-up copy or the original (fileInUse), whichever of .mp3 and .m4a was asked for. Feeds and
 * links use this address, so files can move without breaking them. With ?download, the browser
 * saves it.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ file: string }> },
): Promise<Response> {
  // Stored in lower case, as the site makes them
  const publicId = AUDIO_FILE.exec((await params).file)?.[1].toLowerCase()
  if (!publicId) return notFound()

  const payload = await getPayload({ config })
  const {
    docs: [audio],
  } = await payload.find({
    collection: 'sermon-audio',
    where: { publicId: { equals: publicId } },
    depth: 0,
    limit: 1,
    pagination: false,
    overrideAccess: false,
  })
  if (!audio) return notFound()

  // Only recordings of published sermons, so a draft or scheduled sermon's can't be heard early.
  // Without a user, the access rules limit this to published sermons.
  const { docs: sermons } = await payload.find({
    collection: 'sermons',
    where: { audio: { equals: audio.id } },
    draft: false,
    overrideAccess: false,
    depth: 0,
    limit: 1,
    pagination: false,
    // Whether there is one, and its slug to name a download
    select: { slug: true },
  })
  if (!sermons.length) return notFound()

  // The audio storage plugin builds file URLs as <account URL>/<container>/<file>
  const accountURL = process.env.AZURE_AUDIO_ACCOUNT_BASEURL?.replace(/\/+$/, '')
  const containerName = process.env.AZURE_AUDIO_CONTAINER_NAME || 'sermons'
  const containerURL = accountURL ? `${accountURL}/${containerName}` : undefined
  const file = fileInUse(audio)
  const location = audioRedirectURL(file.url, containerURL)
  if (!location) return notFound()

  // Without Azure the file is on this site, where the link's download attribute does the job
  const connectionString = process.env.AZURE_AUDIO_CONNECTION_STRING
  const download = new URL(request.url).searchParams.has('download')
  if (download && connectionString && containerURL && !location.startsWith('/')) {
    const url = await downloadURL({
      location,
      containerURL,
      containerName,
      connectionString,
      filename: `${sermons[0].slug || 'sermon'}${file.extension}`,
    })
    // A new, short-lived link each time, which no cache may keep
    return redirect(url, 'private, no-store')
  }

  return redirect(location, 'public, max-age=3600')
}

// A redirect has no body, so HEAD gets the same answer without touching the file
export const HEAD = GET
