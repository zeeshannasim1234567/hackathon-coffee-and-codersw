"""local: ./exports folder | s3: upload + presigned URL."""
from .. import config


def save(name: str, data: bytes, content_type: str = "text/csv") -> dict:
    if config.STORAGE == "s3" and config.S3_BUCKET:
        import boto3
        s3 = boto3.client("s3", region_name=config.AWS_REGION)
        key = f"manifests/{name}"
        s3.put_object(Bucket=config.S3_BUCKET, Key=key, Body=data, ContentType=content_type)
        url = s3.generate_presigned_url("get_object", Params={"Bucket": config.S3_BUCKET, "Key": key}, ExpiresIn=3600)
        return {"storage": "s3", "location": f"s3://{config.S3_BUCKET}/{key}", "url": url}
    config.EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    (config.EXPORT_DIR / name).write_bytes(data)
    return {"storage": "local", "location": str(config.EXPORT_DIR / name), "url": f"/exports/{name}"}
