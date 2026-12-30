import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { startSrp } from "../src/srp";

// Reference values computed with the Python srp package.
const SALT = Buffer.from(Array.from({ length: 16 }, (_, i) => i)).toString("base64");
const SECRET = Buffer.from([0x80, ...Array.from({ length: 255 }, (_, i) => (i + 1) % 251)]);
const CASES = [
  ["s2k", "HtVR8TH1Fh2Dy1WEx/qQYUFvSGtGZjuJJgqPEir8iAO61UfpaZLkySh/QHTesjeJ1Xwh6ISiS8XzzApSRc8beJRQuol/cU4Ex7bn602t8AxUxGVBK5i/dFjwKF4egXbpPpWdoi/rg0QfvJ2XxpQO8QukiiId+8lTofqjH/X75z7T7DbZYSZama0ORtL7C863vtCYhkN1YROognSj1YaWEknP9KwNPqbyoKdGUiCDtnd6aul5MmpNFRR5FlzKTcKCyK/h9zrMRS06dlHF5dgOosqsVKGZKjkv59LcvBxeYxCrq56GwkrrapQN7omIYbEmNJWVp/PujkxMfaGI3xf2Ag==", "FHaPLFmBdTULcHAZHUw1Bx8bgpjGXlQq1vxF28Ojduc=", "hL1eiJxHnWyV8TNxL2wxAwDrrC2DK4nDkh6uvoma6DU="],
  ["s2k_fo", "I8yuTPQspF2/5bqrSMdfpaVKkyUSBOyW+rrTLiOO3eh75zIJCF27d/neAErvCVXGHVclk0Ah6/+cKJwyDSISTPAEHGi1i/0gB7eza7uRJjDVPBWIzOx0b76TgBMTijx4TVTqqMEXIlRHEngsEF2R1jbZh29djX8ueLzb2NdRwZwvDGjLtSSqFsgRSD3puQOe11dlvwkT60C1rBOPzYBL+5uiqbDlgprcxlzkBRrOtYoyL5RQ2mqChA/wJDOmJHZ50usocUOWOLpfTASf8ucVK9MDku8Pi7AkYpBVAs24SccuLVtd4Llo5eeTXHdPFx4b86NZLpt9T+GjIzuCxS9GaQ==", "YK1O/hAKlcspWeZvIlbBgFYIyezosKJTrMUfZboJew8=", "huoikstPZ0MDllbosnoWZFFa4sUmsrdyfgVHbOIB+Hw="],
] as const;

test.each(CASES)("password proof matches the reference (%s)", (protocol, b, m1, m2) => {
  const srp = startSrp("julie.martin@icloud.com", SECRET);
  expect(createHash("sha256").update(Buffer.from(srp.a, "base64")).digest("hex")).toBe("8c057c5ab08ade83843950b2203cf83a20a6df95c4fb11981fc3b2faa6266d7d");
  expect(srp.answer("Lune-Bleue-42 é", { salt: SALT, b, iteration: 20130, protocol })).toEqual({ m1, m2 });
});
