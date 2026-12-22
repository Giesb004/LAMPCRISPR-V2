"""Controleer de goedgekeurde bestanden bij elke volledige pytest-run.

SHA-256 van de bestanden uit commit 34b2c1c3ca5c97346f505f9b1820a5e1d2a4fbf9.
Deze controle werkt ook zonder Git-historie, bijvoorbeeld in een zip-archief.
"""
from hashlib import sha256
from pathlib import Path

ROOT = Path(__file__).resolve().parent
APPROVED = {
    "README.md": "6515d53c8912e4864a5e53c510b7da9841f68541a00d967e35ba080e754ebf86",
    "build_single.py": "6a62241f5649290d05d4a16270ad6a4c7e1b88301e8acbf3900203034a888a05",
    "docs/engine.js": "70abc94f70c7ad68e70ee3f2a01111498382470a8c63da917127058e60eca16d",
    "docs/worker.js": "7e245590ca84d5fa1f189bfc1461b86b1d4ab9b22bd0811ba2b92a19d1235f48",
    "examples/demo_target.fasta": "f2236204b69b79ab56af49846c0e5536e343b261bf7fc56674893ce1e36cfee7",
    "lampcrispr/__init__.py": "8d8270776c97b41bcfd60708701a0efaaeaa76b894555da09601dd995bfa3c9e",
    "lampcrispr/__main__.py": "79ee6f134c5c5193377cf9b189cbdcc3e2095e49ba9cec310114441c15a917c4",
    "lampcrispr/cli.py": "1ec5a3aaa68722ebda3aecb29b3723320d55e3d21832e05fa5f2e21d6027740e",
    "lampcrispr/crispr.py": "b9ebacebf846bafa8ad1ba5c0fa40792346c62e9653781731f95b90a703b89d4",
    "lampcrispr/design.py": "1739804508260eb9563007baaec6e1c2871a0989bebfd0bc1e54e787da893d65",
    "lampcrispr/pipeline.py": "e8cfa13cf91d434820546c912f5d074102b2187154e1176638d48e7ea904d068",
    "lampcrispr/report.py": "ca01b8f9bc881db865bada5463940635ae27f1434b87d20eb662175ec2b7b19c",
    "lampcrispr/seqio.py": "2889f3fe00729a11fe70f84a8f9d8922de541d01c5db001e9e8987fa28722da2",
    "lampcrispr/thermo.py": "dbbff472c604b8a1c0445e0a909298f1ec6307be933d60cb24fd7e312292d6d5",
    "lampcrispr_single.py": "7889be52464f791255ea44ade853e8996bd7ceddebf667216370d505f34b0f70",
    "pyproject.toml": "b103877287b4a0ae432be7b25d1b76db7839a422420066d07d18f379cb5e1054",
    "tests/test_design.py": "6d0aeb670cfe63e2db85ca31dd0c7ce32fbc0034e578750ec52c88460cf748a7",
    "validation/README.md": "3c270b770687986c181f1bcce2397861c421c568131a685a2409ef4ce8ab93df",
    "validation/audit.py": "f3318a13e50f9a6b48f9a82cb513b974cd8da6fb14f908deb7018ffa71e1bc5f",
    "validation/calibrate.py": "90b2281fa6864ad7222e06db9dd350bc82d88bf21f4cedf6f944be453bda426a",
    "validation/check_published.py": "6600e069d149a8f3666eae3f1c6003e0095a3594a8e00444cf9aa6a318bb0e7f",
    "validation/harvest.py": "663fdfe0f3e1d39d6e318ce8eedd9be7f7f8421a6b53c09a87ddb65a784e7e5a",
    "validation/inverted_repeats.py": "5342658fed4eea8224a23ac50c292852338f3c9d2a60dfbbcc1918c0dbe44e79",
    "validation/map_to_target.py": "a983b0eac7534c644dd9d98f1f59f4690c10272076a1b0dbe2d2610bddc534ac",
    "validation/parity_check.py": "662e433b3ebc0daa6b83d6f89bca213cb127af98b788b68778f982ead40f1712",
    "validation/published_sets.json": "c67350e27cb7888922a92afeb9ffbcb0a50a0beeb3112de9f929c91e9f4a50d4",
    "validation/score_published.py": "0e2278c2411714fb8ed2d0244b3de9b835c19658ca8931f838bd72aecf06b384",
}


def test_approved_files():
    changed = []
    for name, digest in APPROVED.items():
        path = ROOT / name
        if not path.is_file() or sha256(path.read_bytes()).hexdigest() != digest:
            changed.append(name)
    assert not changed, f"Ontbrekende of gewijzigde bestanden: {changed}"
