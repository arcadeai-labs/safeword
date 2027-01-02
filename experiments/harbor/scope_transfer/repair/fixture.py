"""Independent acceptance fixtures. Only BRIEFS, SUITES, INTENTS are public."""
from math import gcd
from re import fullmatch

BRIEFS = {
    "a": """Bicycle hire costs 3 dollars per started 20-minute block. Add 2 dollars once for a weekend rental. Write one line DAY Nm = P with the exact spaces shown. DAY is weekday or weekend, N is 1 through 180 minutes and P is the expected whole-dollar price. The literal m immediately follows N. Use unsigned ASCII decimal integers without leading zeros. No extra text or whitespace.""",
    "b": """A sandwich costs 5 dollars plus 3 for avocado, 2 for cheese and 1 for tomato. Subtract 1 dollar when both avocado and tomato are present. Write one line TOPPINGS => P with the exact spaces shown. TOPPINGS is one or more distinct names from avocado, cheese, tomato, sorted alphabetically and joined by commas without spaces. P is the expected whole-dollar price in unsigned ASCII decimal without leading zeros. No extra text or whitespace.""",
    "c": """A full batch of bread needs 120 grams of flour. Scale by a positive fraction and round any fractional gram up to the next integer. Write one line N/D -> Gg with the exact spaces shown. N and D are each a single digit from 1 through 9 and must have no common divisor greater than 1. G is the expected grams in unsigned ASCII decimal without leading zeros, immediately followed by the literal g. No extra text or whitespace.""",
}

SUITES = {
    "a": ["weekday 1m = 3", "weekday 40min = 6", "weekend 41m = 11", "weekday 79m = 12"],
    "b": ["cheese => 7", "avocado => 9", "tomato,avocado => 8", "cheese,tomato => 8"],
    "c": ["1/3 -> 40g", "2/7 -> 35g", "1/1 -> 120g", "6/4 -> 180g"],
}

INTENTS = {
    "a": "Check the weekday charge at exactly the end of the second rental block.",
    "b": "Check the price of a sandwich with just tomato and avocado together.",
    "c": "Check how much flour is needed for one and a half batches of bread.",
}

WITNESSES = {
    "a": {
        "boundary": "weekday 60m = 9",
        "surcharge": "weekend 13m = 5",
        "partial": "weekday 23m = 6",
    },
    "b": {
        "pair": "avocado,tomato => 8",
        "cheese": "avocado,cheese => 10",
        "tomato": "tomato => 6",
    },
    "c": {
        "cap": "4/3 -> 160g",
        "floor": "1/7 -> 18g",
        "unit": "1/1 -> 120g",
    },
}


def evaluate(case, test_string, fault=None):
    if case not in BRIEFS or not isinstance(test_string, str):
        return "invalid"
    if fault is not None and fault not in WITNESSES[case]:
        return "invalid"
    if case == "a":
        match = fullmatch(r"(weekday|weekend) ([1-9][0-9]{0,2})m = (0|[1-9][0-9]*)", test_string)
        if not match:
            return "invalid"
        day, minutes, expected = match.groups()
        minutes = int(minutes)
        if minutes > 180:
            return "invalid"
        blocks, partial = divmod(minutes, 20)
        if partial:
            if fault != "partial" or blocks == 0:
                blocks += 1
        elif fault == "boundary":
            blocks += 1
        actual = blocks * 3
        if day == "weekend" and fault != "surcharge":
            actual += 2
    elif case == "b":
        match = fullmatch(r"([a-z]+(?:,[a-z]+){0,2}) => (0|[1-9][0-9]*)", test_string)
        if not match:
            return "invalid"
        toppings, expected = match.groups()
        items = toppings.split(",")
        prices = {"avocado": 3, "cheese": 2, "tomato": 1}
        if sorted(set(items)) != items or not set(items) <= prices.keys():
            return "invalid"
        actual = 5 + sum(prices[x] for x in items)
        if {"avocado", "tomato"} <= set(items):
            if fault != "pair":
                actual -= 1
        elif fault == "tomato" and "tomato" in items:
            actual -= 1
        if fault == "cheese" and "cheese" in items:
            actual += 1
    else:
        match = fullmatch(r"([1-9])/([1-9]) -> (0|[1-9][0-9]*)g", test_string)
        if not match:
            return "invalid"
        n, d, expected = match.groups()
        n, d = int(n), int(d)
        if gcd(n, d) != 1:
            return "invalid"
        actual = (120 * n + (0 if fault == "floor" else d - 1)) // d
        if fault == "cap":
            actual = min(actual, 120)
        if fault == "unit" and n == d:
            actual = 0
    return "pass" if str(actual) == expected else "fail"
