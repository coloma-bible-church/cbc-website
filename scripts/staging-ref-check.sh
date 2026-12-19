#!/usr/bin/env bash
# Refuses to deploy code that didn't come from this repository: the staging site runs whatever it's given with
# its own settings and data, and the repository is public, so anyone can open a pull request. A branch or tag
# here can only be made by someone who may push, so those pass. A pull request must come from one of this
# repository's own branches, not a fork. A bare commit must be on one of its branches.
#
#   bash scripts/staging-ref-check.sh <ref>   (GITHUB_REPOSITORY and GH_TOKEN set, as in a workflow)
set -euo pipefail
ref=${1:?usage: staging-ref-check.sh <ref>}
repo=${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is not set}

if [[ $ref =~ ^refs/pull/([0-9]+)/(head|merge)$ ]]; then
  number=${BASH_REMATCH[1]}
  # null when the fork that made it was deleted
  from=$(gh api "repos/$repo/pulls/$number" --jq '.head.repo.full_name // "a deleted fork"')
  if [ "$from" != "$repo" ]; then
    echo "::error::Pull request #$number comes from $from, not this repository: staging deploys only this repository's own code. Push its branch here (after reading all of it) and deploy that."
    exit 1
  fi
elif [[ $ref =~ ^[0-9a-f]{40}$ ]]; then
  # A commit from a fork's pull request can be fetched by its id too, so check it's on a branch here
  dir=$(mktemp -d)
  trap 'rm -rf "$dir"' EXIT
  git -C "$dir" init -q
  git -C "$dir" fetch -q --filter=blob:none "https://github.com/$repo" '+refs/heads/*:refs/remotes/origin/*'
  if ! git -C "$dir" branch -r --contains "$ref" 2>/dev/null | grep -q .; then
    echo "::error::Commit $ref isn't on any branch of this repository, so it isn't deployed to staging"
    exit 1
  fi
fi
echo "Deploying $ref, from this repository"
