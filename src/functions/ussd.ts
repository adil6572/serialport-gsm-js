import Helper from "node-pdu/PDU/Helper.js";

type LegacyCallback<T> = (result?: T, error?: Error) => void;

interface UssdListener {
  addModemListener(listener: { match: (newpart: string) => boolean; process: (newpart: string) => void }): void;
  emit(event: "onNewIncomingUSSD", payload: IncomingUssdEvent): boolean;
  executeCommand(
    command: string,
    callback: LegacyCallback<unknown>,
    priority?: boolean,
    timeout?: number
  ): { logic: (newpart: string) => unknown };
}

interface IncomingUssdEvent {
  status: "Incoming USSD";
  data: {
    text?: string;
    follow?: string;
    followCode: string;
  };
}

type UssdCommandResult =
  | { status: "success"; request: "ussd"; data: string }
  | { status: "fail"; request: "ussd"; data: string };

interface LogicResult<T> {
  resultData: T;
  returnResult: boolean;
}

const decodeUssdFollowCode = (followCode: string): string | undefined => {
  switch (followCode) {
    case "0":
      return "no further action required";
    case "1":
      return "further action required";
    case "2":
      return "terminated by network";
    case "4":
      return "operation not supported";
    default:
      return undefined;
  }
};

export const installUssdSupport = (modem: UssdListener & { sendUSSD?: typeof sendUSSD }): void => {
  modem.addModemListener({
    match: (newpart) => newpart.startsWith("+CUSD: "),
    process: (newpart) => {
      const splittedNewpart = newpart.substring(7).split(",");
      const followCode = splittedNewpart[0];
      const follow = decodeUssdFollowCode(followCode);

      let text: string | undefined;
      if (splittedNewpart.length > 1) {
        const decodable = /"(.*?)"/g.exec(splittedNewpart[1]);
        if (decodable?.[1]) {
          text = Helper.decode16Bit(decodable[1]);
        } else {
          text = splittedNewpart[1];
        }
      }

      modem.emit("onNewIncomingUSSD", {
        status: "Incoming USSD",
        data: {
          text,
          follow,
          followCode
        }
      });
    }
  });

  function sendUSSD(
    command: string,
    callback?: LegacyCallback<UssdCommandResult>,
    timeout = 1000
  ): Promise<UssdCommandResult> | void {
    if (typeof callback !== "function") {
      return new Promise<UssdCommandResult>((resolve, reject) => {
        sendUSSD(command, (result, error) => {
          if (error) {
            reject(error);
            return;
          }
          if (result) {
            resolve(result);
          }
        }, timeout);
      });
    }

    const item = modem.executeCommand(`AT+CUSD=1,"${command}",15`, (result, error) => {
      callback(result as UssdCommandResult | undefined, error);
    }, false, timeout);

    item.logic = (newpart: string): LogicResult<UssdCommandResult> | void => {
      if (newpart === ">" || newpart === "OK") {
        return {
          resultData: {
            status: "success",
            request: "ussd",
            data: newpart
          },
          returnResult: true
        };
      }

      if (newpart === "ERROR") {
        return {
          resultData: {
            status: "fail",
            request: "ussd",
            data: "Cannot exec ussd"
          },
          returnResult: true
        };
      }

      return undefined;
    };
  }

  modem.sendUSSD = sendUSSD;
};
