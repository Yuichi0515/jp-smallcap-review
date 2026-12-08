"""バッチのバージョンを返す・表示する。"""

__version__ = "0.1.0"


def get_version() -> str:
    """バッチのバージョン文字列を返す。"""
    return __version__


if __name__ == "__main__":
    print(get_version())
