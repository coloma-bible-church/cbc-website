#!/usr/bin/env bash
# Makes the site's MongoDB collections that have 400 RU/s of their own, before the site or a restore
# touches the database. Cosmos DB lets at most 25 collections share the database's 1000 RU/s, so
# every collection past those needs throughput of its own. Payload makes its collections through
# the MongoDB driver, which can't ask for that, and Cosmos DB won't decide it by itself: once the
# account has a total throughput limit (main.bicep sets one), it makes a collection with its own
# throughput only when asked for it explicitly. So this script asks, and Payload then finds the
# collection already there. See "Adding a collection" in docs/OPERATIONS.md.
#
# The deploy (.github/workflows/deploy.yml) runs it right after applying main.bicep, and the restore
# drill (.github/workflows/restore-drill.yml) before it starts its copy of the site or restores into
# it. It only makes what's missing: a collection that's there already keeps its documents and the
# indexes Payload made for it, which is also why these collections aren't in main.bicep (every
# deploy would set them back to what main.bicep says, without Payload's indexes).
#
#   scripts/dedicated-collections.sh <resource group> <Cosmos DB account> [database, default cbc]
set -euo pipefail

rg=${1:?Usage: $0 <resource group> <Cosmos DB account> [database]}
account=${2:?Usage: $0 <resource group> <Cosmos DB account> [database]}
database=${3:-cbc}

# Every collection past the 25 that share the database's throughput, by the name Payload gives it
# in MongoDB: the slug as Mongoose makes it plural (one ending in "s" stays as it is, and "event"
# becomes "events"), or _<slug>_versions for versions.
#
# dedicatedCollections in main.bicep must always equal the number of names here, so change the two
# together, in the same pull request. main.bicep makes room in the account's throughput limit for
# exactly that many collections of 400 RU/s, and this script fills it. A name here without its room
# fails the deploy (Cosmos DB refuses to go over the limit); room without a name here leaves Payload
# to make the collection, which Cosmos DB refuses too, so the site can't start.
#
# groupme-posts: GroupMe announcements (src/collections/GroupMePosts). activities: the activity log,
# whose slug is "activity" (src/activity). bulletins and _bulletins_versions: the weekly bulletin
# (src/collections/Bulletins) and its versions.
collections=(groupme-posts activities bulletins _bulletins_versions)

for name in "${collections[@]}"; do
  # "show" exits with 3 only when the collection isn't there. Anything else (signed out, Azure
  # busy) stops the script rather than risk making a collection over one that exists, which would
  # replace its settings, Payload's indexes among them.
  status=0
  error=$(az cosmosdb mongodb collection show -g "$rg" -a "$account" -d "$database" -n "$name" \
    -o none 2>&1) || status=$?
  case $status in
    0)
      echo "$name is there already"
      ;;
    3)
      echo "Making $name, with 400 RU/s of its own"
      # No shard key, as Payload's other collections, and no indexes: Payload makes its own when
      # the site first starts
      az cosmosdb mongodb collection create -g "$rg" -a "$account" -d "$database" -n "$name" \
        --throughput 400 -o none
      ;;
    *)
      echo "$error" >&2
      echo "::error::Couldn't tell whether $database has the collection $name" >&2
      exit 1
      ;;
  esac
done
