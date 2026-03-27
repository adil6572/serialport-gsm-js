declare module "node-pdu" {
  interface PduHeader {
    getPointer(): number;
    getSegments(): number;
    getCurrent(): number;
  }

  interface PduPart {
    getHeader(): PduHeader | null;
    toString(): string;
  }

  interface PduAddress {
    getPhone(): string | null;
    getType(): {
      getType(): number;
      getPlan(): number;
    };
  }

  interface PduData {
    getText(): string | null;
    getParts(): PduPart[];
  }

  interface PduScts {
    getIsoString(): string;
  }

  interface PduDcs {
    _dataEncoding: number;
    setUseMessageClass(value: boolean): void;
  }

  interface ParsedDeliverPdu {
    getAddress(): PduAddress;
    getData(): PduData;
    getScts(): PduScts | null;
    getDcs(): PduDcs;
    getSca(): PduAddress;
  }

  interface SubmitPdu {
    setAddress(address: string): void;
    setData(data: string): void;
    getDcs(): PduDcs;
    getParts(): PduPart[];
  }

  interface NodePduModule {
    Submit(): SubmitPdu;
    parse(pdu: string): ParsedDeliverPdu;
  }

  const pdu: NodePduModule;
  export = pdu;
}

declare module "node-pdu/PDU/Helper" {
  interface NodePduHelper {
    ALPHABET_7BIT: string;
    EXTENDED_TABLE: string;
    decode16Bit(text: string): string;
    decode7Bit(text: string, inLen?: number, alignBits?: number): string;
  }

  const helper: NodePduHelper;
  export = helper;
}

declare module "node-pdu/PDU/Helper.js" {
  interface NodePduHelper {
    ALPHABET_7BIT: string;
    EXTENDED_TABLE: string;
    decode16Bit(text: string): string;
    decode7Bit(text: string, inLen?: number, alignBits?: number): string;
  }

  const helper: NodePduHelper;
  export = helper;
}
