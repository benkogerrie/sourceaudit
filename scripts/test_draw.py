import unittest
from draw import draw


class Draw(unittest.TestCase):
    def test_circle(self):
        ops = [{"name": n} for n in "ABCDEF"]
        ops[0]["conflicts"] = ["B", "C"]
        for seed in range(200):
            pairs = draw(ops, seed)
            self.assertEqual(set(pairs), set("ABCDEF"))
            self.assertEqual(set(pairs.values()), set("ABCDEF"))
            for a, b in pairs.items():
                self.assertNotEqual(a, b)
                self.assertNotEqual(pairs[b], a)
                self.assertNotIn({a, b}, [{"A", "B"}, {"A", "C"}])
        self.assertEqual(draw(ops, 7), draw(ops[::-1], 7))
        self.assertGreater(len({str(sorted(draw(ops, s).items())) for s in range(20)}), 5)

    def test_impossible(self):
        with self.assertRaises(ValueError):
            draw([{"name": "A"}, {"name": "B"}], 1)
        with self.assertRaises(ValueError):
            draw([{"name": "A", "conflicts": ["B"]}, {"name": "B"}, {"name": "C"}], 1)
