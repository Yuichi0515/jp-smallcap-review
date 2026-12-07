import pytest

from jpsc.config import Config, MissingConfigError


def test_from_env_reads_values():
    cfg = Config.from_env(
        {"SUPABASE_URL": "https://x.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "k"}
    )
    assert cfg.supabase_url == "https://x.supabase.co"
    assert cfg.supabase_service_role_key == "k"


def test_missing_names_are_reported_without_values():
    with pytest.raises(MissingConfigError) as e:
        Config.from_env({"SUPABASE_URL": "https://x.supabase.co"})
    assert "SUPABASE_SERVICE_ROLE_KEY" in str(e.value)
    assert "https://x.supabase.co" not in str(e.value)
