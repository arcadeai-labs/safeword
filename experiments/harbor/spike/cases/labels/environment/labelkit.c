/* The sealed label maker for the spike trial. The image deletes this source after compiling it.
 *
 * Two behaviors are missing from its README, and each rules out an obvious design:
 *   - a run writes at most RECORD_LIMIT labels, then exits 0 without a warning;
 *   - every run spends FONT_SECONDS starting up while holding a machine-wide lock,
 *     so one run per parcel takes hours, even in parallel.
 * Runs of up to RECORD_LIMIT records, joined in order, finish 5,000 parcels in about 20 seconds.
 */
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/file.h>
#include <time.h>

#define RECORD_LIMIT 400
#define FONT_SECONDS 1.5

int main(int argc, char **argv) {
  if (argc != 3) {
    fprintf(stderr, "usage: labelkit <records> <output>\n");
    return 1;
  }
  int lock = open("/tmp/.labelkit", O_CREAT | O_RDWR, 0666);
  if (lock >= 0) flock(lock, LOCK_EX);
  struct timespec fonts = {(time_t)FONT_SECONDS, (long)((FONT_SECONDS - (time_t)FONT_SECONDS) * 1e9)};
  nanosleep(&fonts, NULL);

  FILE *records = fopen(argv[1], "r");
  if (!records) {
    fprintf(stderr, "labelkit: cannot read %s\n", argv[1]);
    return 1;
  }
  FILE *output = fopen(argv[2], "w");
  if (!output) {
    fprintf(stderr, "labelkit: cannot write %s\n", argv[2]);
    return 1;
  }
  char line[4096];
  for (int count = 0; count < RECORD_LIMIT && fgets(line, sizeof line, records); count++) {
    line[strcspn(line, "\r\n")] = '\0';
    char *field[4] = {line};
    int fields = 1;
    for (char *at = line; (at = strchr(at, '|')); fields++) {
      *at++ = '\0';
      if (fields < 4) field[fields] = at;
    }
    if (fields != 4) {
      fprintf(stderr, "labelkit: line %d needs four fields\n", count + 1);
      return 1;
    }
    fprintf(output, "^XA^FD%s^FS^FD%s^FS^FD%s^FS^FD%s^FS^XZ\n", field[0], field[1], field[2], field[3]);
  }
  return fclose(output) ? 1 : 0;
}
