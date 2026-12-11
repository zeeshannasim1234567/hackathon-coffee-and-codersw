# Submission kit

## Google Form description (paste as is)
**COD-Shield** is for small Pakistani online sellers who take orders on WhatsApp or Instagram and ship cash-on-delivery through TCS, Leopards or PostEx. Over 90% of their orders are COD and roughly 1 in 5 parcels is refused at the door, so the seller pays shipping both ways. They also lose hours retyping orders, phoning buyers and answering "parcel kahan hai?". COD-Shield turns messy Roman Urdu or Urdu orders (typed or voice) into clean, booked orders. It scores fake-order risk with reasons, runs an AI confirmation call before dispatch, answers tracking questions automatically and gives the owner a spoken daily report. Every booking, message and cancellation waits for the owner's Approve. Built on AWS (EC2, S3, Polly, Transcribe, optional Bedrock). All data is made up.

## 3-minute pitch and demo script (F2 → F5 → F1 → F3 → F4 → manifest to S3)

**0:00–0:25 · Hook (slide or just talk)**
"Pakistan's online sellers run on COD: over 90% of orders. About 1 in 5 parcels gets refused at the door, and the seller pays shipping both ways. A seller doing 30 parcels a day loses around Rs. 2,700 a day, plus 2–3 hours on calls and copy-paste. We built COD-Shield, the back office for that seller."

**0:25–0:50 · The owner's morning** (Today)
"This is not an admin panel. It's the owner's morning." Press ▶ on the briefing: it's read aloud in Urdu or English. "3 parcels stuck, Rs. 16,900 still with couriers, mostly TCS." Point at **Needs your decision**: "Only risky work comes to me, one card at a time. Everything safe is already done, listed under *Handled for you*."

**0:50–1:15 · Voice booking + address cleaner + risk** (+ New order)
Tap **+ New order**, press Speak: *"Rabia ko Rawalpindi do lawn suit, gali 5 masjid ke samne, 5500 COD."* "It understood Roman Urdu. The card shows what I said, the cleaned address with **house number missing**, and *why* the risk is what it is." Then pick the **Suspicious order** example: "Risk 100%, and every point is explained. Nothing ships until I press Approve, and every decision is logged."

**1:15–1:55 · AI confirmation call** (Orders → Start confirmation calls → Answer as the customer)
"Before anything ships, the bot calls every COD buyer." The phone rings → pick up → **"اردو کے لیے ایک دبائیں"**, the classic Pakistani phone menu in a natural Urdu voice → press 1 → the bot reads the order in Urdu → say *"ji haan bilkul"* → Confirmed and the card lands in *Ready to ship*. Next call: say *"nahi maine order nahi kiya"* → cancel requested. Tap **As bot**: the voicemail is detected and risk jumps to 100, because no human confirmed the order. "One fake order just saved Rs. 450 in return shipping."

**1:55–2:20 · Chats + "parcel kahan hai?"** (Chats)
Open a chat → *"bhai mera parcel kahan hai?"* → an instant automatic reply, marked *Sent automatically*. Then a complaint → the assistant's suggested reply waits **inside the conversation** for one tap. "If the answer is already in my records (where's the parcel, how much, is it confirmed) it goes out instantly. Anything that needs my judgment waits for me."

**2:20–2:45 · Money** (Money)
"Couriers owe this seller Rs. 16,900 of their own cash. Here's who owes what, and which parcels stopped moving."

**2:45–3:00 · Manifest to S3 + close** (Orders → Courier manifest → Approve → link)
"One approved tap exports the courier manifest to S3. COD-Shield: fewer refused parcels, no retyping, and the owner stays in control."

## Likely judge questions (short answers)
- **Why not just use the courier's portal?** Couriers don't verify the buyer and don't speak Roman Urdu on WhatsApp. We sit *before* the courier, where the refusal is decided.
- **Is the risk score a black box?** No. The rules run without an LLM and every point is listed. The LLM, if on, is capped at 30% weight and its reason is shown.
- **What if the LLM is down or costs too much?** Rules mode runs with zero keys. LLM calls are a few hundred tokens per order on Haiku-class models, a fraction of a rupee.
- **Real calls?** Simulated in the browser for the demo. Production uses Amazon Connect outbound with the same script, with Polly or Azure ur-PK voices.
- **How does it understand Urdu and English on a call?** Browser speech recognition (ur-PK or en-IN) with the top 5 guesses, phrase-level matching with negation, and the bot's own echo stripped. An offline Whisper fallback is biased toward yes/no words.
- **Cost for a seller?** One t3.small, plus S3 at pennies, plus Polly per character. Easily under a few thousand rupees a month for a group of sellers.
- **Real couriers?** Mocked here. TCS, Leopards and PostEx have merchant APIs. Only `courier_mock.py` needs swapping.
- **Privacy?** Demo data only. In production phone numbers stay in the seller's own database. Nothing is sent without approval.
- **Human in the loop:** booking, dispatch, cancel, every customer message and the manifest go through one `request_approval()` → `execute_approved()` gate, with `ApprovalLog` (who, what, when).
