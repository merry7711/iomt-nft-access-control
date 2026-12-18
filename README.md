# IoMT NFT Access Control: code and raw data

Code and raw measurement data for the supplementary evaluation of the paper:

> M. A. Araghizadeh and M. Rezaei Javaherian, "Design of a Novel Internet of Medical Things Architecture Based on Non-Fungible Tokens and Fog Computing over a Blockchain Platform" (in Persian).

The repository contains the revised smart contract (patient identity as a non-transferable NFT, device binding with independent device keys, patient consent with expiry and versioning), the automated security tests, the load test on a four-validator Hyperledger Besu (QBFT) network, and the fog-node overhead measurement. All identities and records used in the tests are synthetic. No private keys, patient data or DPAPI-protected files are included.

## Where each result of the paper comes from

| Paper | Description | Raw data | Code |
|---|---|---|---|
| Sec. 4-1 | 64 local contract tests (positive and negative) | `registry-v3-results.json` | `test/registry-v3.cjs` |
| Sec. 4-1 | 13 checks on a single-node Besu network | `registry-v3-besu-results.json` | `test/registry-v3-besu.cjs` |
| Sec. 3-9, Table 4 | Test environment (hardware, software) | `revision-hardware.json` | |
| Sec. 4-5, Table 5 | Load test: 288 transactions, concurrency 1/4/8, three repeats | `revision-load-results.json` | `test/revision-load.cjs`, `ops/revision-network.cjs`, `ops/revision-node.ps1` |
| Sec. 4-6, Table 6 | Fog-node overhead: 1/8/32 devices, 3936 records of 1 KiB | `fog-components-results.json` | `test/fog-components.cjs`, `storage/vault.cjs` |
| Tables 5 and 6 | Summary statistics computed from the raw files | `new-summary.json` | `tools/summarize.py` |

`revision-load-startup-attempt.json` records a first start of the load test that ran before the RPC endpoint was ready (connection refused, no observations); the complete run is `revision-load-results.json`.

## Layout

```
contracts/   Solidity contracts (NFTIoTRegistryV3.sol is the version evaluated in the paper; NFTIoTFinalV2.sol is the previous step)
artifacts/   ABI and bytecode compiled with solc 0.8.20
client/      contract client helpers (ethers v6)
device/      device simulator (EIP-712 signed records)
storage/     off-chain encrypted storage at the fog node (AES-256-GCM)
ops/         network setup and helper scripts (Windows / PowerShell)
test/        tests and measurement scripts
web/         small web interface used during development
tools/       summary script for the published tables
*.json       raw results of the runs
```

## Environment used

Windows 10 Pro, Intel Core i5-4210U, 12 GiB RAM, Java 21, Hyperledger Besu 25.7.0, Node.js 24.19.0, Solidity 0.8.20, OpenZeppelin Contracts 4.9.6. Four QBFT validators ran on the same host with a 2 s block period.

## Reproducing

```powershell
npm ci --ignore-scripts
node test/registry-v3.cjs                          # local contract tests (Ganache)
node ops/revision-network.cjs <fresh-runtime-dir>  # creates a new four-validator QBFT network
0..3 | ForEach-Object { & ./ops/revision-node.ps1 -Action start -Index $_ }
# wait until RPC on port 18700 responds and reports four validators
node test/revision-load.cjs
0..3 | ForEach-Object { & ./ops/revision-node.ps1 -Action stop -Index $_ }
node test/fog-components.cjs
python tools/summarize.py                          # rebuilds new-summary.json from the raw files
```

Some scripts contain absolute Windows paths of the original test machine (Besu, Java and runtime directories). Adjust them before running on another computer, and always use a fresh runtime directory so that the published result files are not overwritten. Validator and wallet keys are generated at run time and protected with Windows DPAPI; they are not part of this repository.

## Limitations

The load test ran on a single computer with at most eight concurrent requests and does not establish the saturation point of the network. The fog-node measurement covers the software components (encryption, storage and signature verification), not a live sensor network. The automated tests show the behaviour of the contract in the defined scenarios and are not a formal security audit.

---

## راهنمای فارسی

این مخزن کد و داده‌های خام ارزیابی تکمیلی مقاله «طراحی یک معماری نوین اینترنت اشیای پزشکی مبتنی بر توکن‌های غیرقابل‌تعویض و رایانش مه بر بستر زنجیره‌بلوکی» را در بر دارد. جدول بالا نشان می‌دهد هر نتیجه مقاله از کدام فایل داده و کدام اسکریپت به دست آمده است. همه داده‌ها مصنوعی‌اند و هیچ کلید خصوصی یا داده بیمار در مخزن وجود ندارد.
