type Encoding = "7bit" | "8bit" | "16bit";

interface PduMessage {
  receiver: string;
  text: string;
  encoding: Encoding;
  alert?: boolean;
}

interface ParsedPdu {
  smsc: string;
  smsc_type: string;
  sender: string;
  sender_type: string;
  encoding: Encoding;
  time: Date;
  text: string;
  udh?: {
    length: string;
    iei: string;
    reference_number?: string;
    parts?: number;
    current_part?: number;
  };
}

interface PduParser {
  generate(message: PduMessage): string[];
  parse(pdu: string): ParsedPdu;
  swapNibbles(value: string): string;
  deSwapNibbles(value: string): string;
  encode16Bit(value: string): string;
  decode16Bit(value: string, dataLength: number): string;
  encode7Bit(value: string): string;
  decode7Bit(value: string, dataLength: number): string;
  detectEncoding(dataCodingScheme: string): Encoding;
}

const encodeHex = (value: string): string =>
  Array.from(value)
    .map((char) => char.charCodeAt(0).toString(16).padStart(4, "0").toUpperCase())
    .join("");

const decodeHex = (value: string): string =>
  value.replace(/.{1,4}/g, (hex) => String.fromCharCode(parseInt(hex, 16)));

const swapNibbles = (value: string): string => {
  const normalized = value.replace(/^\+/, "");
  const padded = normalized.length % 2 === 0 ? normalized : `${normalized}F`;
  let result = "";
  for (let index = 0; index < padded.length; index += 2) {
    result += `${padded[index + 1]}${padded[index]}`;
  }
  return result.toUpperCase();
};

const deSwapNibbles = (value: string): string => {
  let result = "";
  for (let index = 0; index < value.length; index += 2) {
    result += `${value[index + 1]}${value[index]}`;
  }
  return result.replace(/F$/i, "");
};

const detectEncoding = (dataCodingScheme: string): Encoding => {
  const normalized = dataCodingScheme.toUpperCase();
  if (normalized === "08" || normalized === "18") {
    return "16bit";
  }
  if (normalized === "04" || normalized === "14") {
    return "8bit";
  }
  return "7bit";
};

const encode7Bit = (value: string): string =>
  Buffer.from(value, "ascii").toString("hex").toUpperCase();

const decode7Bit = (value: string, dataLength: number): string =>
  Buffer.from(value, "hex").toString("ascii").slice(0, dataLength);

const encode16Bit = (value: string): string => encodeHex(value);

const decode16Bit = (value: string, dataLength: number): string =>
  decodeHex(value).slice(0, dataLength);

const pduParser: PduParser = {
  generate(message) {
    let pdu = "00";
    let parts = 1;

    if (message.encoding === "16bit" && message.text.length > 70) {
      parts = message.text.length / 66;
    } else if (message.encoding === "7bit" && message.text.length > 160) {
      parts = message.text.length / 153;
    }

    parts = Math.ceil(parts);

    const TPMTI = 1;
    const TPSRR = 32;
    const TPUDHI = 64;

    let submit = TPMTI;
    if (parts > 1) {
      submit |= TPUDHI;
    }
    submit |= TPSRR;

    pdu += submit.toString(16);
    pdu += "00";

    const receiverSize = message.receiver.replace(/^\+/, "").length.toString(16).padStart(2, "0");
    const receiver = swapNibbles(message.receiver);
    const receiverType = "81";

    pdu += `${receiverSize}${receiverType}${receiver}`;
    pdu += "00";

    if (message.encoding === "16bit") {
      pdu += message.alert === true ? "18" : "08";
    } else {
      pdu += message.alert === true ? "10" : "00";
    }

    const pdus: string[] = [];

    for (let index = 0; index < parts; index += 1) {
      pdus[index] = pdu;

      const length =
        message.encoding === "16bit"
          ? parts === 1
            ? 70
            : 66
          : parts === 1
            ? 160
            : 153;

      const text = message.text.slice(index * length, index * length + length);
      const userData = message.encoding === "16bit" ? encode16Bit(text) : encode7Bit(text);
      let size = userData.length / 2;

      if (parts > 1 && message.encoding === "16bit") {
        size += 6;
      }

      pdus[index] += size.toString(16).padStart(2, "0");

      if (parts > 1) {
        pdus[index] += "05000300";
        pdus[index] += parts.toString(16).padStart(2, "0");
        pdus[index] += (index + 1).toString(16).padStart(2, "0");
      }

      pdus[index] += userData;
    }

    return pdus;
  },

  parse(pdu) {
    let cursor = 0;

    const bufferMain = Buffer.from(pdu.slice(0, 4), "hex");
    const smscSize = bufferMain[0];
    const smscType = bufferMain[1].toString(16);
    cursor = smscSize * 2 + 2;
    const smscNum = deSwapNibbles(pdu.slice(4, cursor));

    const buffer = Buffer.from(pdu.slice(cursor, cursor + 6), "hex");
    cursor += 6;
    const smsDeliver = buffer[0];
    const smsDeliverBits = smsDeliver.toString(2).padStart(8, "0");
    const udhi = smsDeliverBits.slice(1, 2) === "1";

    let senderSize = buffer[1];
    if (senderSize % 2 === 1) {
      senderSize += 1;
    }

    const senderType = buffer[2].toString(16);
    const encodedSender = pdu.slice(cursor, cursor + senderSize);
    let senderNum = "";

    if (senderType === "91") {
      senderNum = deSwapNibbles(encodedSender);
    } else if (senderType === "d0") {
      senderNum = decode7Bit(encodedSender, encodedSender.length).replace(/\0/g, "");
    }

    cursor += senderSize;
    cursor += 2;

    const dataCodingScheme = pdu.slice(cursor, cursor + 2);
    cursor += 2;

    const encoding = detectEncoding(dataCodingScheme);
    const timestamp = deSwapNibbles(pdu.slice(cursor, cursor + 14));

    let time = new Date();
    time.setUTCFullYear(Number(`20${timestamp.slice(0, 2)}`));
    time.setUTCMonth(Number(timestamp.slice(2, 4)) - 1);
    time.setUTCDate(Number(timestamp.slice(4, 6)));
    time.setUTCHours(Number(timestamp.slice(6, 8)));
    time.setUTCMinutes(Number(timestamp.slice(8, 10)));
    time.setUTCSeconds(Number(timestamp.slice(10, 12)));

    const timezoneNibble = parseInt(timestamp.slice(12, 13), 10);
    const timezoneBits = timezoneNibble.toString(2).padStart(4, "0");
    const factor = timezoneBits.slice(0, 1) === "1" ? 1 : -1;
    const firstTimezoneOctet = parseInt(`0${timezoneBits.slice(1, 4)}`, 2).toString(10);
    const timezoneDiff = Number(`${firstTimezoneOctet}${timestamp.slice(13, 14)}`);
    time = new Date(time.getTime() + timezoneDiff * 15 * 1000 * 60 * factor);

    cursor += 14;

    const dataLength = parseInt(pdu.slice(cursor, cursor + 2), 16);
    cursor += 2;

    let udhLength = "";
    let iei = "";
    let referenceNumber: string | undefined;
    let parts: string | undefined;
    let currentPart: string | undefined;

    if (udhi) {
      udhLength = pdu.slice(cursor, cursor + 2);
      iei = pdu.slice(cursor + 2, cursor + 4);

      if (iei === "00") {
        referenceNumber = pdu.slice(cursor + 6, cursor + 8);
        parts = pdu.slice(cursor + 8, cursor + 10);
        currentPart = pdu.slice(cursor + 10, cursor + 12);
      } else if (iei === "08") {
        referenceNumber = pdu.slice(cursor + 6, cursor + 10);
        parts = pdu.slice(cursor + 10, cursor + 12);
        currentPart = pdu.slice(cursor + 12, cursor + 14);
      }

      const headerSize = parseInt(udhLength, 16);
      if (encoding === "16bit") {
        if (iei === "00") {
          cursor += (headerSize - 2) * 4;
        } else if (iei === "08") {
          cursor += (headerSize - 2) * 4 + 2;
        } else {
          cursor += (headerSize - 2) * 2;
        }
      }
    }

    let text = "";
    if (encoding === "16bit") {
      text = decode16Bit(pdu.slice(cursor), dataLength);
    } else if (encoding === "7bit") {
      text = decode7Bit(pdu.slice(cursor), dataLength);
    }

    const data: ParsedPdu = {
      smsc: smscNum,
      smsc_type: smscType,
      sender: senderNum,
      sender_type: senderType,
      encoding,
      time,
      text
    };

    if (udhi) {
      data.udh = {
        length: udhLength,
        iei
      };

      if (iei === "00" || iei === "08") {
        data.udh.reference_number = referenceNumber;
        data.udh.parts = parts ? parseInt(parts, 16) : undefined;
        data.udh.current_part = currentPart ? parseInt(currentPart, 16) : undefined;
      }
    }

    return data;
  },

  swapNibbles,
  deSwapNibbles,
  encode16Bit,
  decode16Bit,
  encode7Bit,
  decode7Bit,
  detectEncoding
};

export default pduParser;
