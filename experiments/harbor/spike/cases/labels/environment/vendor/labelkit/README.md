# labelkit 4.2

Turns parcel records into printer-ready labels.

    vendor/labelkit/labelkit <records> <output>

`records` is a text file with one parcel per line: `id|name|address|postcode`. labelkit writes one label per line to `output`, in input order, and replaces the file if it exists.

labelkit exits 0 on success. It exits 1 and prints a message if it can't read the records, can't write the output or finds a line without four fields. After an error, `output` may be incomplete.

## Limits

- **400 labels per run.** labelkit ignores every record after the 400th and still exits 0. Split larger jobs into runs of 400 or fewer.
- **One run at a time.** A second run waits for the first to finish, so running copies side by side saves no time.
- **4,094 bytes per record**, not counting the line ending.

Output files have no header or footer. You can join the files from several runs in order, and the result is the same as one long run.

## Speed

Each run takes about 1.5 seconds, whether it has 1 record or 400. We measured these jobs on the depot PC:

| Parcels | Runs of 400 | Total time   |
| ------- | ----------- | ------------ |
| 400     | 1           | 1.5 seconds  |
| 2,000   | 5           | 7.5 seconds  |
| 5,000   | 13          | 19.6 seconds |

labelkit is supplied as a compiled program for Linux. The source is not included.
