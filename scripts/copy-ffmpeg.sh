#!/usr/bin/env bash
# Puts FFmpeg, which cleans up sermon recordings and isn't on App Service, at <release folder>/bin/ffmpeg
# (scripts/assemble-release.sh, and deploy.yml's tests). It's the Linux x64 build inside the imageio-ffmpeg
# wheel on PyPI, checked by SHA-256: PyPI never lets a published file be replaced, and BtbN, whose build it
# is, deletes its own after a while. To move to a newer one, change the address and SHA-256 together, both
# from https://pypi.org/project/imageio-ffmpeg/#files (the manylinux x86_64 wheel).
#
#   bash scripts/copy-ffmpeg.sh <release folder>
set -euo pipefail
release=${1:?usage: copy-ffmpeg.sh <release folder>}
# imageio-ffmpeg 0.8.2 (FFmpeg 9.0.2)
url=https://files.pythonhosted.org/packages/5d/14/3b70aad546d18016d41ab45f41046ea0ab857a9b353fdf12f3f07a7a6f15/imageio_ffmpeg-0.8.2-py3-none-manylinux_2_28_x86_64.whl
sha256=4749aa8d7c46c0c194373e97d0dba0b8cee66cd1c4fcea84a91ac37d46f79dc1

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --retry 3 -o "$tmp/ffmpeg.whl" "$url"
echo "$sha256  $tmp/ffmpeg.whl" | sha256sum -c --quiet -
mkdir -p "$release/bin"
ffmpeg=$release/bin/ffmpeg
unzip -p "$tmp/ffmpeg.whl" 'imageio_ffmpeg/binaries/ffmpeg-linux-x86_64-*' > "$ffmpeg"
chmod +x "$ffmpeg"

# Two seconds of made-up sound through every filter and encoder the site uses (FLAC, then MP3), then the
# MP3 read back (src/sermons/sound/recipe.ts): a build that's missing one fails here, before a deploy
run() { "$ffmpeg" -hide_banner -nostdin -loglevel error "$@"; }
trim='atrim=start=0.5:end=1.5,asetpts=PTS-STARTPTS'
run -f lavfi -i anoisesrc=d=2:r=44100:a=0.1 \
  -af "$trim,aformat=channel_layouts=mono|stereo,highpass=f=70,asplit[voice][ear];[ear]highpass=f=300[heard];[voice][heard]sidechaingate=threshold=-50dB:ratio=2:range=-10dB:attack=5:release=200,dynaudnorm=f=500:g=15:p=0.9:m=8,acompressor=threshold=-32dB:ratio=4:attack=15:release=250:knee=6,ebur128=framelog=quiet:peak=true" \
  -c:a flac -compression_level 0 -sample_fmt s16 -f flac "$tmp/check.flac"
run -format_whitelist flac -i "$tmp/check.flac" \
  -af 'volume=10dB,aresample=96000,alimiter=limit=0.7943:attack=5:release=50:level=false' \
  -c:a libmp3lame -b:a 96k -f mp3 "$tmp/check.mp3"
run -format_whitelist mp3,mov -i "$tmp/check.mp3" \
  -af "asplit[kept][whole];[kept]aformat=channel_layouts=mono|stereo,ebur128=framelog=quiet,anullsink;[whole]highpass=f=70,asetnsamples=n=4410:p=0,astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=Peak_level,ametadata=mode=print:key=lavfi.astats.Overall.Peak_level:file=-" \
  -f null - > "$tmp/levels.txt"
grep -q Peak_level "$tmp/levels.txt"
echo "FFmpeg is at $ffmpeg"
