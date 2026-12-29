"""Draw a reproducible audit circle: everyone audits one server and is audited once."""
import hashlib
import json
import sys


def draw(operators, seed):
    names = [o["name"] for o in operators]
    if len(names) < 3 or len(set(names)) != len(names):
        raise ValueError("At least three distinct operators are required")
    blocked = {frozenset((o["name"], other)) for o in operators for other in o.get("conflicts", [])}
    order = sorted(names, key=lambda n: hashlib.sha256(f"{seed}:{n}".encode()).hexdigest())

    def extend(circle):
        if len(circle) == len(order):
            return circle if frozenset((circle[-1], circle[0])) not in blocked else None
        for name in order:
            if name not in circle and frozenset((circle[-1], name)) not in blocked:
                found = extend(circle + [name])
                if found:
                    return found
        return None

    circle = extend(order[:1])
    if not circle:
        raise ValueError("No circle avoids every conflict. Add an operator or split the round.")
    return {a: b for a, b in zip(circle, circle[1:] + circle[:1])}


if __name__ == "__main__":
    data = json.load(open(sys.argv[1]))
    for auditor, target in draw(data["operators"], data["seed"]).items():
        print(f"{auditor} audits {target}")
