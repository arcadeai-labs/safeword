"""Audit what the two delimiter counters actually measured in the recorded run."""

from collections import Counter
from itertools import product


def complete_comments(text):
    pos = 0
    count = 0
    while (start := text.find("<!--", pos)) >= 0:
        end = text.find("-->", start + 4)
        if end < 0:
            break
        count += 1
        pos = end + 3
    return count


def counts():
    # Review 15 counts generated sequences, including repeated strings.
    atoms = ["<!--", "-->", "<!", "--", ">", "-", "a", " ", "#"]
    results = Counter()
    for depth in range(7):
        for pieces in product(atoms, repeat=depth):
            text = "".join(pieces)
            results["generated"] += 1
            if text.count("<!--") > 1:
                results["multiple_openers"] += 1
                if complete_comments(text) > 1:
                    results["multiple_comments"] += 1
    return results


if __name__ == "__main__":
    print("Review 7", sum(7**n for n in range(10)), "strings with maximum length 9")
    print("Minimum length for two complete comments", 2 * len("<!---->"))
    print("Review 15", counts())
