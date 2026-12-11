# Sample inputs (DEMO, all made up)

Paste these into the **Inbox** (pick Owner or Customer) or the **Customer phone**. Most are also one-click chips in the Inbox.

| # | Type | Sender | Input | What to expect |
|---|---|---|---|---|
| 1 | Clean Roman Urdu | Owner | `Ali ko Lahore 2 black shirts COD 3500, number 0300-0000108, address house 77 street 12 model town` | Full parse, address 90% |
| 2 | Voice transcript | Owner | `Sana ko Islamabad bhejna hai teen kurtiyan aur ek dupatta, total 6200 COD, number 0300 0000103, G-11/2 street 41 house 221` | Number words → qty 4, trusted buyer, Safe |
| 3 | Messy address | Customer 03000000120 | `mujhe 2 lawn suit chahiye. pata: gali 5 masjid ke samne doodh wali dukaan ke paas, rawalpindi. 5500 cod. naam Rabia` | "house number missing", landmark extracted |
| 4 | Fraud-looking | Customer 03000000106 | `URGENT 10 watches bhejo multan foran, cod 25000, naam Asad, chowk ke paas. abhi bhejo` | Risk 100: earlier refusals, reused phone, landmark only, pressure words |
| 5 | Urdu script | Customer 03000000121 | `السلام علیکم، مجھے 2 شرٹس چاہیے، کراچی، مکان نمبر 45 گلی 3 گلشن، 3200 روپے` | City, qty, amount, house and street parsed |
| 6 | Incomplete | Owner | `Kamran bhai ko 1 perfume bhej do COD` | Missing phone, city and amount flagged in red; owner edits before approving |
| 7 | "k" amounts | Owner | `bhai lahore wala order, 3 hoodies black, 4.5k, johar town block R2 house 14, Bilal, 0321-0000177` | COD 4500 |
| 8 | Invalid phone | Owner | `ek watch 2500 pindi satellite town near commercial market 0300-12345` | "Phone invalid" +25 |
| 9 | Courier named | Owner | `Usman ka order: do joote size 9, PostEx se, faisalabad, D ground ke peeche, rs 6000, 03000000104` | Courier PostEx, landmark-only |
| 10 | Tracking | Customer 03000000104 | `bhai mera parcel kahan hai? 4 din ho gaye` | Auto-reply: stuck 6 days at Leopards sorting |
| 11 | Tracking by ID | Customer | `LP5520071 ka status?` | "Out for delivery…" |
| 12 | Complaint | Customer 03000000103 | `shoes ka size chhota aaya hai aur aik toota hua bhi hai, exchange karwa dein` | Draft apology for approval (never auto-sent) |
| 13 | Cancel | Customer 03000000108 | `bhai mera order cancel kar dein, ab nahi chahiye` | Cancel-order draft for approval |
| 14 | Call answers | Customer phone | `Ji haan bilkul bhej dein` / `Nahi maine order nahi kiya` / `Abhi busy hoon baad mein` / `ہاں جی` / decline | Confirmed / Cancel requested / Unclear / Confirmed / No answer |
