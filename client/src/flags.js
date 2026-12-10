const FLAGS = {
  Algeria: "🇩🇿",
  Argentina: "🇦🇷",
  Armenia: "🇦🇲",
  Australia: "🇦🇺",
  Austria: "🇦🇹",
  Belgium: "🇧🇪",
  "Bosnia and Herzegovina": "🇧🇦",
  Brazil: "🇧🇷",
  Bulgaria: "🇧🇬",
  Cameroon: "🇨🇲",
  Canada: "🇨🇦",
  Colombia: "🇨🇴",
  "Congo DR": "🇨🇩",
  "Costa Rica": "🇨🇷",
  Croatia: "🇭🇷",
  "Czech Republic": "🇨🇿",
  "Côte d'Ivoire": "🇨🇮",
  Denmark: "🇩🇰",
  Ecuador: "🇪🇨",
  Egypt: "🇪🇬",
  England: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
  Finland: "🇫🇮",
  France: "🇫🇷",
  Gabon: "🇬🇦",
  Georgia: "🇬🇪",
  Germany: "🇩🇪",
  Ghana: "🇬🇭",
  Guinea: "🇬🇳",
  "Guinea-Bissau": "🇬🇼",
  Holland: "🇳🇱",
  Hungary: "🇭🇺",
  Israel: "🇮🇱",
  Italy: "🇮🇹",
  "Ivory Coast": "🇨🇮",
  Jamaica: "🇯🇲",
  Japan: "🇯🇵",
  "Korea Republic": "🇰🇷",
  Mexico: "🇲🇽",
  Morocco: "🇲🇦",
  Netherlands: "🇳🇱",
  "New Zealand": "🇳🇿",
  Nigeria: "🇳🇬",
  "Northern Ireland": "🇬🇧",
  Norway: "🇳🇴",
  Paraguay: "🇵🇾",
  Poland: "🇵🇱",
  Portugal: "🇵🇹",
  "Republic of Ireland": "🇮🇪",
  Romania: "🇷🇴",
  Scotland: "🏴󠁧󠁢󠁳󠁣󠁴󠁿",
  Senegal: "🇸🇳",
  Serbia: "🇷🇸",
  Slovakia: "🇸🇰",
  Slovenia: "🇸🇮",
  Spain: "🇪🇸",
  Sweden: "🇸🇪",
  Switzerland: "🇨🇭",
  Turkey: "🇹🇷",
  Türkiye: "🇹🇷",
  Ukraine: "🇺🇦",
  "United States": "🇺🇸",
  Uruguay: "🇺🇾",
  Uzbekistan: "🇺🇿",
  Wales: "🏴󠁧󠁢󠁷󠁬󠁳󠁿",
};

export function flag(nationality) {
  return FLAGS[nationality] || "";
}

const PARTICLES = new Set(["de", "da", "di", "del", "della", "van", "von", "der", "den", "dos", "st"]);

export function shirtName(name) {
  const parts = String(name || "").split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || "";
  const previous = parts[parts.length - 2].replace(".", "").toLowerCase();
  if (PARTICLES.has(previous)) return parts.slice(-2).join(" ");
  return parts[parts.length - 1];
}
