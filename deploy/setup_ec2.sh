#!/bin/bash
# Run ON the EC2 instance (Amazon Linux 2023, t3.small) after cloning the repo into ~/cod-shield.
set -e
sudo dnf install -y python3.11 python3.11-pip nodejs git
cd ~/cod-shield/backend
python3.11 -m venv .venv && .venv/bin/pip install -q -r requirements.txt
cd ../frontend && npm ci && npm run build
cd .. && [ -f .env ] || cp .env.example .env
sudo cp deploy/codshield.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now codshield
echo "Up on http://$(curl -s http://169.254.169.254/latest/meta-data/public-ipv4)/"
