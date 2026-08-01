const DIGITS = ["零", "壹", "贰", "叁", "肆", "伍", "陆", "柒", "捌", "玖"];
const SMALL_UNITS = ["", "拾", "佰", "仟"];
const GROUP_UNITS = ["", "万", "亿", "兆", "京"];

function integerToUppercase(value: number) {
  const integerText = String(value);
  let result = "";
  let zeroCount = 0;

  for (let index = 0; index < integerText.length; index += 1) {
    const digit = Number(integerText[index]);
    const position = integerText.length - index - 1;
    const smallUnitIndex = position % 4;
    const groupUnitIndex = Math.floor(position / 4);

    if (digit === 0) {
      zeroCount += 1;
    } else {
      if (zeroCount > 0) result += DIGITS[0];
      zeroCount = 0;
      result += `${DIGITS[digit]}${SMALL_UNITS[smallUnitIndex]}`;
    }

    if (smallUnitIndex === 0 && zeroCount < 4) {
      result += GROUP_UNITS[groupUnitIndex] || "";
    }
  }

  return result || DIGITS[0];
}

export function formatRmbUppercase(amount: number) {
  if (!Number.isFinite(amount) || amount < 0) return "-";

  const totalCents = Math.round(amount * 100);
  const integerPart = Math.floor(totalCents / 100);
  const jiao = Math.floor(totalCents / 10) % 10;
  const fen = totalCents % 10;
  let result = `${integerToUppercase(integerPart)}元`;

  if (jiao === 0 && fen === 0) return `${result}整`;
  if (jiao > 0) result += `${DIGITS[jiao]}角`;
  if (jiao === 0 && fen > 0 && integerPart > 0) result += DIGITS[0];
  if (fen > 0) result += `${DIGITS[fen]}分`;

  return result;
}
