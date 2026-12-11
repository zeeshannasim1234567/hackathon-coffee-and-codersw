import io
import json
from unittest.mock import Mock

import boto3
import pytest

from app import config
from app.providers import llm, stt, tts


def test_bedrock_uses_configured_region_and_text_blocks(monkeypatch):
    monkeypatch.setattr(config, "LLM_PROVIDER", "bedrock")
    monkeypatch.setattr(config, "BEDROCK_REGION", "ap-southeast-2")
    monkeypatch.setattr(config, "BEDROCK_MODEL_ID", "amazon.nova-lite-v1:0")
    client = Mock()
    client.converse.return_value = {
        "output": {"message": {"content": [{"reasoningContent": {}}, {"text": "COD"}, {"text": " Shield"}]}}
    }
    factory = Mock(return_value=client)
    monkeypatch.setattr(boto3, "client", factory)

    assert llm.complete("Keep it short", "What is the demo called?", temperature=0) == "COD Shield"
    assert factory.call_args.args == ("bedrock-runtime",)
    assert factory.call_args.kwargs["region_name"] == "ap-southeast-2"
    assert client.converse.call_args.kwargs["inferenceConfig"]["temperature"] == 0


def test_polly_reuses_clip_and_sends_urdu_script_to_browser(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "TTS_PROVIDER", "polly")
    monkeypatch.setattr(tts, "CACHE", tmp_path)
    polly = Mock(return_value=b"mp3")
    monkeypatch.setattr(tts, "_polly", polly)

    assert tts.synthesize("آپ کا آرڈر تیار ہے", "ur-female") is None
    assert tts.synthesize("Your order is ready", "en-male", gap="off") == b"mp3"
    assert tts.synthesize("Your order is ready", "en-male", gap="off") == b"mp3"
    polly.assert_called_once_with("Your order is ready", "Arthur", "en-GB")


def test_polly_failure_leaves_browser_speech_available(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "TTS_PROVIDER", "polly")
    monkeypatch.setattr(tts, "CACHE", tmp_path)
    monkeypatch.setattr(tts, "_polly", Mock(side_effect=RuntimeError("Polly unavailable")))

    assert tts.synthesize("Your order is ready", "en-male") is None
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("language", ["ur", None])
def test_transcribe_uses_private_input_and_output_and_cleans_up(monkeypatch, language):
    monkeypatch.setattr(config, "STT_PROVIDER", "transcribe")
    monkeypatch.setattr(config, "S3_BUCKET", "cod-shield-test")
    storage, service = Mock(), Mock()
    client = Mock(side_effect=lambda name, **kwargs: {"s3": storage, "transcribe": service}[name])
    monkeypatch.setattr(boto3, "client", client)
    storage.get_object.return_value = {
        "Body": io.BytesIO(json.dumps({"results": {"transcripts": [{"transcript": "order confirmed"}]}}).encode())
    }
    service.get_transcription_job.return_value = {"TranscriptionJob": {"TranscriptionJobStatus": "COMPLETED"}}

    assert stt.transcribe(b"voice data", "note.webm", language) == "order confirmed"
    options = service.start_transcription_job.call_args.kwargs
    job = options["TranscriptionJobName"]
    prefix = f"transcribe/{job}/"
    assert options["Media"] == {"MediaFileUri": f"s3://cod-shield-test/{prefix}audio"}
    assert options["OutputBucketName"] == "cod-shield-test"
    assert options["OutputKey"] == f"{prefix}transcript.json"
    if language:
        assert options["LanguageCode"] == "ur-PK"
        assert "IdentifyLanguage" not in options
    else:
        assert options["IdentifyLanguage"] is True
        assert options["LanguageOptions"] == ["ur-PK", "en-US", "hi-IN"]
    assert storage.delete_objects.call_args.kwargs["Delete"]["Objects"] == [
        {"Key": f"{prefix}audio"}, {"Key": f"{prefix}transcript.json"},
    ]
    service.delete_transcription_job.assert_called_once_with(TranscriptionJobName=job)
