# 🛡️ COD-Shield: "Karobar, protected."

**AWSome Build Hackathon 1.0 (GIKI) · Theme: Karobar, Redefined · Tracks: 01 Orders & Operations + 02 Customers**

> ⚠️ **DEMO DATA.** Every customer, phone number (fake `0300-0000xxx` range), address and parcel in this repo is made up and labelled DEMO. The courier API is a **mock**. All code was written during the hackathon (11–12 Dec).

COD-Shield is a copilot for small Pakistani online sellers who take orders on WhatsApp or Instagram and ship cash-on-delivery through TCS, Leopards or PostEx. It reads messy Roman Urdu or Urdu orders, typed or spoken. It cleans the address, scores the fake-order risk with reasons and runs an AI confirmation call before dispatch. It answers "parcel kahan hai?" automatically and gives the owner a spoken morning report. **Nothing risky happens until the owner taps Approve.**

[Open the live COD-Shield demo](https://d25sqs5lcekb0d.cloudfront.net/). Ask the team for the demo login.

## 1. The problem (research)

| Pain | Evidence |
|---|---|
| Almost everything is COD | Over 95% of Pakistani e-commerce transactions were COD ([ADB/UNESCAP via ProPakistani](https://propakistani.pk/2018/06/28/95-of-e-commerce-transactions-in-pakistan-are-cash-on-delivery-report/)). 86.7% of retailers processed more than 70% of online orders as COD ([Business Recorder](https://www.brecorder.com/news/amp/40062711)). |
| Refused / returned COD parcels | Roughly 1 in 5 COD parcels returns to origin undelivered ([DHL Pakistan](https://www.dhl.com/discover/en-pk/e-commerce-advice/e-commerce-best-practice/subscription-marketing/how-pakistani-e-commerce-sellers-can-reduce-cod-returns)). One seller case went from 30% refusals to 7% after address verification ([ProPakistani](https://propakistani.pk/2023/07/24/e-commerce-can-logistics-be-resolved/)). See also [Profit: the true cost of COD](https://profit.pakistantoday.com.pk/2020/07/11/the-true-cost-of-cash-on-delivery-cod/). |
| The seller pays both ways | A refused parcel costs forward and return shipping plus blocked stock. We assume about Rs. 450 a parcel (configurable). |
| Manual everything | Orders arrive as Roman Urdu text or voice notes, get retyped into courier portals and are confirmed by phoning each buyer. "Parcel kahan hai?" is answered one by one. |

**The arithmetic for a seller shipping 30 COD parcels a day:** a 20% refusal rate is about 6 refused parcels, about Rs. 2,700 a day lost on shipping alone. Add about 2–3 hours a day spent on confirmation calls, retyping and tracking replies.

## 2. What it does

| # | Feature | Human approval |
|---|---|---|
| F1 | **AI confirmation call.** The bot calls the buyer in Roman Urdu and records Confirmed / Cancel requested / No answer / Unclear, then updates the risk score. | Owner approves the dispatch or the cancellation |
| F2 | **Voice booking.** The owner speaks ("Ali ko Lahore 2 shirts COD 3500…") and gets a structured order draft. | Owner approves, with editable fields, before booking |
| F3 | **"Parcel kahan hai?" bot.** It finds the parcel by phone or tracking ID and replies in Roman Urdu, and can read the reply aloud. | Answers that come straight from the records (parcel location, order price and items, order status, tracking number, address) send instantly. Complaints, cancellations, refunds and anything the records can't answer become drafts |
| F4 | **Daily owner summary.** Stuck parcels, unpaid COD per courier, pending approvals and risky orders, spoken aloud. | Read-only |
| F5 | **Address cleaner.** Turns "gali 5, masjid ke samne…" into {house, street, area, landmark, city, province} with a confidence score and the missing fields. | Shown and editable in the approval card |

**Call outcome sets the risk:** a cancel request or a **machine/bot answering** sets risk to **100** (do not ship: no human confirmed). No answer is at least 70 (Risky, unverified), an unclear answer at least 45 (Check), and a confirmed answer takes 35 points off.

**Explainable COD risk (0–100):** deterministic rules always run (first-time buyer with a high COD, earlier refusals, invalid or reused phone, landmark-only address, unusual quantity, pressure words, call outcome). When an LLM is configured, its opinion is blended in at 30%. Every score shows its **reasons with points**. Bands: 0–30 Safe 🟢, 31–60 Check 🟠, 61–100 Risky 🔴.

**Impact counter:** every automated action logs an estimate of the minutes saved (and the Rs saved on avoided refused parcels), shown live on the Today screen.

### Built for the owner, not as an admin panel
We studied seller tools (Shopify mobile, Daraz Seller Center's "Required actions", COD-risk dashboards from Razorpay, Cashfree and Delhivery), human-in-the-loop review patterns and recent hackathon entries for WhatsApp-first shops (for example, AWS Builder Center's "We didn't build another dashboard"). Three lessons shaped the UI:
1. **A queue of decisions beats tables.** The *Today* screen leads with a greeting, a spoken briefing (Urdu or English) and **Needs your decision**: one card at a time, most urgent first, approve with `A` or reject with `R`.
2. **Show the evidence before asking for one click.** Every card shows what the customer actually wrote or said, *why* the risk score is what it is, and in plain words **what happens if you approve**, with the outgoing message editable.
3. **Only route risky work to the human.** Safe read-only work (answers from the shop's own records, calls, cleaning addresses) happens automatically and is listed under *Handled for you*, so the queue stays short.

| Screen | Owner question it answers |
|---|---|
| **Today** | What needs me right now, and what did the assistant already do? |
| **Chats** | Who is messaging me? WhatsApp-style threads, with the assistant's suggested reply waiting inside the conversation |
| **Orders** | Where is every order? A pipeline board: Needs you → Confirming by call → Ready to ship → Shipped |
| **Money** | How much COD do couriers still owe me, and which parcels stopped moving? |
| **Customer's phone (demo)** | What does my customer experience? The live call and chat, for the demo |

The **+ New order** button is always one tap away: speak or paste an order the way you'd tell a helper. The layout works on a phone (bottom tab bar) as well as on a laptop.

### Responsible design
- **One approval gate** ([approval.py](backend/app/services/approval.py)): `request_approval()` creates a draft and only `execute_approved()` can run it. That covers booking, dispatch, cancellation, customer replies and manifest export. Every decision goes into `ApprovalLog` (who, what, when), shown in *Handled for you* on the Today screen.
- Auto-sends are limited to read-only facts already in the database: parcel location and status, order price and items, order status, tracking number and delivery address (`services/facts.py`). They never change an order. Everything that needs a judgment (complaint, refund, exchange, cancellation, an unknown question) waits for Approve.
- Made-up data only, labelled in the UI banner, the seed files and the CSV export.
- **Works offline with no keys** (`LLM_PROVIDER=rules`), so the demo can't die if an API is down. The LLM output is strict JSON validated by Pydantic, with a fallback to the rule engine.

## 3. Architecture

```mermaid
flowchart LR
  subgraph Browser["React + Tailwind (Vite)"]
    T[Today: decision queue + briefing] --- CH[Chats] --- O[Orders board & calls] --- M[Money] --- C[Customer phone simulator]
    MIC[Web Speech STT ur-PK] -.-> T & C
  end
  Browser -- REST /api --> API[FastAPI]
  API --> PIPE[Pipeline: intent → parser → address → risk]
  PIPE --> GATE{{Approval gate}}
  GATE --> DB[(SQLite)]
  GATE --> MOCK[Courier mock: TCS / Leopards / PostEx]
  API --> LLM["LLM provider: rules, Anthropic, or Bedrock"]
  API --> ST["Storage: local or S3"]
  API --> TTS["TTS: cached ur-PK neural voices, Polly, or browser"]
  API --> STT["STT: browser, faster-whisper small, or Transcribe"]
  subgraph AWS
    EC2[EC2: app host] 
    S3[(S3: manifests + voice notes)]
    POL[Polly]
    TR[Transcribe]
    BR[Bedrock]
  end
  ST -.-> S3
  TTS -.-> POL
  STT -.-> TR
  LLM -.-> BR
```

Each provider is switched with one env var (see [.env.example](.env.example)).

## 4. Run it locally (about 3 minutes)

```bash
# backend (Python 3.11+)
cd backend
python -m venv .venv && .venv/Scripts/activate      # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000           # seeds DEMO data on first start
pytest -q                                           # 17 tests: parser, address, risk, call answers, approval gate, calls, manifest, voices

# frontend
cd ../frontend
npm install
npm run dev                                         # http://localhost:5173
```
Open **http://127.0.0.1:8000** (the backend serves the built UI). On Windows, `localhost` can add a 2-second delay per connection, so use the IP.

**The voice**
- **Urdu neural voices from the server**, the same in every browser: **Uzma** (`ur-PK-UzmaNeural`, female, Pakistani Urdu) reads the language menu, Urdu calls and the Urdu briefing by default; Neural voices leave about 1 s of silence after each sentence, so the server cuts it to a natural 0.35 s to keep the call from sounding laggy, and **Prabhat** (`en-IN-PrabhatNeural`, male) handles English calls. Amazon Polly has no Urdu voice. `TTS_PROVIDER=auto` uses the official **Azure AI Speech** API when `AZURE_SPEECH_KEY` is set, and otherwise the free Edge read-aloud voices (`edge-tts`: fine for a demo, not for production). `TTS_PROVIDER=browser` switches back to browser voices.
- Urdu lines are written in **Urdu script**, with names, cities and products transliterated (*Sana Malik → ثنا ملک*), so the voice pronounces them natively.
- Every clip is **cached**: fixed prompts are rendered at startup and each call's script is prefetched while the phone rings, so the bot answers without delay. If the voice service is down, the browser's voice takes over.

**Understanding the answer**
- The mic opens 0.7 s after the bot stops, so it doesn't catch the bot's own "…say yes or no". If it still does, that prompt is stripped before the answer is read.
- English mode listens in **en-IN**, which understands Roman Urdu replies ("haan ji", "nahi") far better than en-US. Urdu mode listens in **ur-PK**.
- The recognizer's top 5 guesses are all checked and the first with a clear meaning wins. Answers are matched as phrases as well as words, with negation ("cancel mat karo", "no problem"), in English, Roman Urdu, Urdu script, English-in-Urdu-script ("یس", "کنفرم") and Devanagari (Urdu heard as Hindi).
- Each customer line in the live call view shows **what it was understood as** and which words decided it.
- **Speech-to-text fallback:** faster-whisper **small** (we benchmarked base, small and large-v3-turbo on Urdu: small with the language set gets "جی ہاں" right in about 2.4 s on CPU; turbo is the most accurate but takes about 9 s). Set `WHISPER_MODEL` to change it.
- **Classic Pakistani phone-menu style:** on pickup a female Urdu voice says "اردو کے لیے ایک دبائیں۔ For English, press 2". Press **1** and the same voice continues in Urdu script; press **2** and a male English voice takes over. Keypad beeps, invalid keys and a no-key timeout are all handled.
- **Voice notes in the chat:** tap the mic in the customer phone to record a WhatsApp-style voice note. The server keeps the audio, transcribes it (faster-whisper offline or Amazon Transcribe) and processes it like a typed message.
- The call uses turn-taking: the bot speaks, then the mic opens. A live level meter shows the mic is hearing you. Every line in the *Live call view* is labelled **Bot** or **Customer**. If the mic picks up the bot's own voice from the speakers, the line is flagged as an **echo** and ignored.
- If the browser's speech service fails (offline, blocked), the mic records 4 seconds and the server transcribes it with **faster-whisper** (offline: `pip install faster-whisper`) or **Amazon Transcribe** (`STT_PROVIDER=transcribe`). To add an LLM, copy `.env.example` to `.env` and set `LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY`, or `LLM_PROVIDER=grok` and `XAI_API_KEY`. With an LLM on, vague or broad messages (text or voice) are understood by the AI and get a draft grounded in the customer's real order records; the draft still waits for your Approve.

## 5. AWS deployment

| Service | Use | Switch |
|---|---|---|
| **EC2** | Hosts FastAPI and the built React app on one t3.micro in the CloudFormation setup | [deploy/](deploy/) |
| **CloudFront** | Provides the HTTPS URL and checks the demo login | [CloudFormation](deploy/cloudformation.yaml) |
| **S3** | Courier manifest CSVs (presigned download link in the UI) and uploaded voice notes | `STORAGE=s3`, `S3_BUCKET=…` |
| **Polly** | Speaks English and Roman Urdu lines in a neural voice (Polly has no Urdu-script voice, so those lines use the browser's Urdu voice) | `TTS_PROVIDER=polly` |
| **Transcribe** | Transcribes uploaded voice notes in Urdu, English, or Hindi on a supported account plan | `STT_PROVIDER=transcribe` |
| **Bedrock** | Amazon Nova Lite handles parsing, risk opinions and complaint replies with rule-based fallback | `LLM_PROVIDER=bedrock` |

### Deploy the HTTPS hackathon demo

The AWS setup uses one EC2 instance for the app, private S3 storage and CloudFront for the password-protected HTTPS URL. The CloudFormation template enables Amazon Nova Lite on Bedrock and neural speech on Polly. Urdu-script playback uses the browser’s voice. The app starts with seeded demo data.

The [CloudFormation template](deploy/cloudformation.yaml) creates this setup. Use an existing private S3 bucket in the stack’s Region and leave Block Public Access enabled. After building the frontend with `npm ci` and `npm run build`, run the following from the repository root with `tar` and `sha256sum` available.

```bash
tar --exclude='__pycache__' -czf cod-shield-release.tar.gz backend/app backend/seed backend/requirements.txt frontend/dist
sha256sum cod-shield-release.tar.gz
```

Upload the archive to the bucket root as `cod-shield-release.tar.gz`. Provide its checksum as `ArchiveSha256`, the bucket name as `ArtifactBucket`, and the Region's AWS-managed IPv4 CloudFront origin-facing prefix list ID as `CloudFrontOriginPrefixListId`. Choose a strong password for the `demo` username. Set `DemoAuthSha256` to the SHA-256 of the full Basic Auth header value, including the `Basic ` prefix. Use a separate random value for `OriginToken`, for example the output of `openssl rand -hex 24`. Keep both the login password and origin token private.

Choose an AWS Region that supports the configured `BedrockModelId` and Polly neural synthesis. The template uses in-Region Nova Lite by default, as supported in Sydney (`ap-southeast-2`).

The app falls back to local rules when Bedrock throttles a request. If Nova Lite returns a daily token limit error during setup, check the account's applied Bedrock quota in the deployment Region. [AWS guidance on Bedrock throttling](https://repost.aws/knowledge-center/bedrock-throttling-error)

The stack creates an EC2 role for the release archive, the bucket’s `voice/` and `manifests/` paths, Polly synthesis, and the selected Bedrock model. Once the stack is complete and the app has started, open `DemoUrl` from the stack outputs and confirm that `/api/health` returns `{"ok":true}` after login.

`SpeechToText` defaults to `browser` on the AWS Free Plan. On an AWS account plan that includes Amazon Transcribe, select `transcribe` to enable server-side audio uploads and transcription. The app deletes temporary input and output files after a job finishes. Add an S3 lifecycle rule to expire objects under `transcribe/` after one day so recordings from interrupted requests and jobs that outlive the request are also removed.

### Manual EC2 setup

Steps (no keys in code: the instance role does the auth):
1. `aws s3 mb s3://cod-shield-demo-<you> --region ap-south-1`
2. Create an IAM role for EC2 with [deploy/iam-policy.json](deploy/iam-policy.json). Replace `YOUR_BUCKET`, `YOUR_REGION`, and `YOUR_ACCOUNT_ID`. On the Free Plan, omit the statements for Amazon Transcribe and its temporary S3 files.
3. Launch Amazon Linux 2023 on a t3.small with that role, and open port 80 (and 22) in the security group.
4. SSH in: `git clone <repo> ~/cod-shield && cd ~/cod-shield && cp .env.example .env`, then edit `.env` (`STORAGE=s3`, `S3_BUCKET`, `TTS_PROVIDER=polly`).
5. `bash deploy/setup_ec2.sh` serves the app at `http://<public-ip>/`.

> Browsers only allow the microphone on **HTTPS or localhost**. Present the live voice demo from `localhost` (still using S3 and Polly through your AWS profile), or put Caddy or an ALB with HTTPS in front of EC2.

### Use S3 from a local demo

Create a private S3 bucket with Block Public Access enabled. The app identity needs `s3:PutObject` and `s3:GetObject` on the bucket's `manifests/*` and `voice/*` object paths. Use the instance role on EC2. For local development with an AWS console sign-in, install the [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html), then run `aws login --profile cod-shield` and install `boto3[crt]>=1.41` in the backend virtual environment.

Set these values in `backend/.env` and restart FastAPI:

```dotenv
STORAGE=s3
S3_BUCKET=your-private-bucket-name
AWS_REGION=ap-south-1
AWS_PROFILE=cod-shield
```

Use the bucket's Region for `AWS_REGION`. After approving a manifest or recording a voice note, COD-Shield saves it in S3 and issues a fresh presigned URL when the browser opens it. Keep AWS credentials in the AWS CLI profile or instance role. The app uses `STORAGE=local` by default.

## 6. Demo data and samples
[backend/seed/seed.py](backend/seed/seed.py) has 10 customers with order histories and call "personas", 12 orders and 15 parcels across 3 couriers. [backend/seed/samples.md](backend/seed/samples.md) has 14 varied inputs: messy, Urdu script, incomplete and fraud-looking. **Reset demo data** (the ⋯ menu, top right) restores everything.

## 7. Honest limitations
- The courier API is mocked. Real TCS, Leopards and PostEx APIs need merchant accounts.
- Calls are simulated in the browser. A real phone line (Amazon Connect) is the next step.
- The rule parser covers common Roman Urdu patterns. Unusual phrasing is where the LLM provider helps.
