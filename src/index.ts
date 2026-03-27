import { SerialPort } from "serialport";
import ModemClass from "./functions/modem";

type ListResult = Awaited<ReturnType<typeof SerialPort.list>>;
type NodeCallback<T> = (error: Error | null, result?: T) => void;

type ModemFactory = (_params?: unknown) => ModemClass;

export const serialport = SerialPort;

export const list = (callback?: NodeCallback<ListResult>): Promise<ListResult> | void => {
  if (typeof callback !== "function") {
    return SerialPort.list();
  }

  SerialPort.list()
    .then((results) => callback(null, results))
    .catch((error: Error) => callback(error));
};

export const Modem: ModemFactory = (_params?: unknown) => new ModemClass(SerialPort);

const SerialPortGSM = {
  serialport,
  list,
  Modem
};

export default SerialPortGSM;
