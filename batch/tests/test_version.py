"""バージョン表示のテスト（issue #5）。"""

import subprocess
import sys

from jpsc.version import get_version


def test_get_version_returns_0_1_0():
    """受け入れ条件: get_version() を呼ぶと、文字列 0.1.0 が返る。"""
    assert get_version() == "0.1.0"


def test_module_prints_version():
    """受け入れ条件: python -m jpsc.version を実行すると、0.1.0 と表示される。"""
    result = subprocess.run(
        [sys.executable, "-m", "jpsc.version"],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout.strip() == "0.1.0"
