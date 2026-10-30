"""
Builds the speaker-recognition model the site uses to suggest who preached a sermon: SpeechBrain's
ECAPA-TDNN trained on VoxCeleb (speechbrain/spkrec-ecapa-voxceleb, Apache-2.0), exported to ONNX
with its spectrogram and normalisation inside, so the site feeds it 10 seconds of plain 16 kHz
audio and gets a 192-number voiceprint back. The length is fixed: the export bakes the length it
was made with into the model's pooling, so it's exact at that length and only close at others.

Run by .github/workflows/voice-model.yml with the packages in requirements.txt:

    python -I export-model.py --revision <commit> --out model.onnx --upstream <folder>

--revision pins the model's commit on Hugging Face; --upstream keeps the files it was built from.
It checks the export against SpeechBrain itself on fixed test signals and fails if they differ,
then prints the file's SHA-256, which is the model's id on the site.
"""

import argparse
import hashlib
import json
import sys

import numpy as np
import onnxruntime
import torch
from speechbrain.inference.speaker import EncoderClassifier
from speechbrain.processing.features import spectral_magnitude
from speechbrain.utils.fetching import LocalStrategy

SOURCE = 'speechbrain/spkrec-ecapa-voxceleb'
RATE = 16000
SECONDS = 10
# The least similarity, by cosine, the export may have to SpeechBrain's own voiceprints
MIN_SIMILARITY = 0.9999


class DftStft(torch.nn.Module):
    """SpeechBrain's STFT (Hamming window, centred, zero padding) as a convolution: torch.stft's
    complex output doesn't export to ONNX"""

    def __init__(self, n_fft=400, hop=160):
        super().__init__()
        self.n_fft, self.hop = n_fft, hop
        window = torch.hamming_window(n_fft)
        k = torch.arange(n_fft // 2 + 1).unsqueeze(1).float()
        n = torch.arange(n_fft).unsqueeze(0).float()
        angle = 2 * torch.pi * k * n / n_fft
        self.register_buffer('cos', (torch.cos(angle) * window).unsqueeze(1))
        self.register_buffer('sin', (-torch.sin(angle) * window).unsqueeze(1))

    def forward(self, audio):
        x = torch.nn.functional.pad(audio.unsqueeze(1), (self.n_fft // 2, self.n_fft // 2))
        real = torch.nn.functional.conv1d(x, self.cos, stride=self.hop)
        imaginary = torch.nn.functional.conv1d(x, self.sin, stride=self.hop)
        return torch.stack([real, imaginary], dim=-1).transpose(1, 2)


class Voiceprint(torch.nn.Module):
    """[1, 160000]: 10 s of 16 kHz audio -> [1, 192]: SpeechBrain's encode_batch, one clip at a time"""

    def __init__(self, encoder):
        super().__init__()
        features = encoder.mods.compute_features
        stft = features.compute_STFT
        assert (stft.sample_rate, stft.n_fft, stft.hop_length, stft.win_length) == (RATE, 400, 160, 400)
        assert stft.center and stft.pad_mode == 'constant' and stft.onesided
        assert not features.deltas and not features.context
        normalise = encoder.mods.mean_var_norm
        assert normalise.norm_type == 'sentence' and not normalise.std_norm
        self.stft = DftStft()
        self.fbanks = features.compute_fbanks
        self.embed = encoder.mods.embedding_model

    def forward(self, audio):
        lengths = torch.ones(audio.shape[0])
        feats = self.fbanks(spectral_magnitude(self.stft(audio)))
        # SpeechBrain's InputNormalization for one whole clip: less its mean over time. Its own code
        # goes through .data, which tracing turns into the traced clip's mean, a constant.
        feats = feats - feats.mean(dim=1, keepdim=True)
        return self.embed(feats, lengths).squeeze(1)


def main():
    args = argparse.ArgumentParser()
    args.add_argument('--revision', required=True)
    args.add_argument('--out', required=True)
    args.add_argument('--upstream', required=True)
    args = args.parse_args()

    torch.manual_seed(0)
    encoder = EncoderClassifier.from_hparams(
        source=SOURCE,
        revision=args.revision,
        savedir=args.upstream,
        run_opts={'device': 'cpu'},
        local_strategy=LocalStrategy.COPY,
    )
    encoder.eval()
    model = Voiceprint(encoder).eval()

    generator = torch.Generator().manual_seed(2026)
    # Noise at three loudnesses
    signals = {f'noise {gain}': torch.randn(1, RATE * SECONDS, generator=generator) * gain for gain in (0.01, 0.1, 0.5)}
    torch.onnx.export(
        model,
        (signals['noise 0.1'],),
        args.out,
        input_names=['audio'],
        output_names=['voiceprint'],
        opset_version=17,
        do_constant_folding=True,
    )

    session = onnxruntime.InferenceSession(args.out, providers=['CPUExecutionProvider'])
    checks = {}
    for name, signal in signals.items():
        with torch.no_grad():
            want = encoder.encode_batch(signal).squeeze(1)[0].numpy()
        got = session.run(None, {'audio': signal.numpy()})[0][0]
        similarity = float(want @ got / (np.linalg.norm(want) * np.linalg.norm(got)))
        checks[name] = round(similarity, 6)
        if similarity < MIN_SIMILARITY:
            sys.exit(f'The export differs from SpeechBrain on {name}: {similarity:.6f}')

    sha256 = hashlib.sha256(open(args.out, 'rb').read()).hexdigest()
    print(json.dumps({'source': SOURCE, 'revision': args.revision, 'seconds': SECONDS, 'sha256': sha256, 'checks': checks}))


if __name__ == '__main__':
    main()
