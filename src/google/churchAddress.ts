// The church's address as Site settings has it, to tell it from another place on the calendar
import { type Address, DEFAULT_ADDRESS } from '@/SiteSettings/format'
import { getCachedGlobal } from '@/utilities/getGlobals'

/** Site settings' address, or the usual one when it can't be read or has no street. Never throws. */
export async function churchAddress(): Promise<Address> {
  try {
    const address = (await getCachedGlobal('site-settings', 0)())?.address
    return address?.street ? address : DEFAULT_ADDRESS
  } catch {
    return DEFAULT_ADDRESS
  }
}
