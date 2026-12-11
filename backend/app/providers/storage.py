"""Save demo exports locally or in a private S3 bucket."""
import re

from .. import config


DOWNLOAD_NAMES = {
    "manifests": re.compile(r"manifest_\d{8}_\d{6}_[0-9a-f]{32}\.csv"),
    "voice": re.compile(r"voice_[0-9a-f]{32}\.(?:webm|mp3)"),
}


def s3_client():
    import boto3

    return boto3.client("s3", region_name=config.AWS_REGION)


def save(name: str, data: bytes, content_type: str = "text/csv") -> dict:
    if config.STORAGE == "s3":
        if not config.S3_BUCKET:
            raise RuntimeError("Set S3_BUCKET when STORAGE=s3")
        folder = "voice" if content_type.startswith("audio/") else "manifests"
        key = f"{folder}/{name}"
        s3_client().put_object(Bucket=config.S3_BUCKET, Key=key, Body=data, ContentType=content_type)
        return {"storage": "s3", "location": f"s3://{config.S3_BUCKET}/{key}", "url": f"/api/files/{key}"}
    config.EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    (config.EXPORT_DIR / name).write_bytes(data)
    return {"storage": "local", "location": str(config.EXPORT_DIR / name), "url": f"/exports/{name}"}


def presign_download(folder: str, name: str) -> str | None:
    pattern = DOWNLOAD_NAMES.get(folder)
    if not config.S3_BUCKET or pattern is None or not pattern.fullmatch(name):
        return None

    params = {"Bucket": config.S3_BUCKET, "Key": f"{folder}/{name}"}
    if folder == "manifests":
        params["ResponseContentDisposition"] = f'attachment; filename="{name}"'
    return s3_client().generate_presigned_url("get_object", Params=params, ExpiresIn=3600)
