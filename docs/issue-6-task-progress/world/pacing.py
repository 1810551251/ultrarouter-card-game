"""Calculate conditional weekly shard distributions from the published game tables, without sampling."""

from fractions import Fraction
import json
from math import comb
from pathlib import Path


MODEL = Path(__file__).resolve().parents[3] / 'backend' / 'model'


def table(name):
    return json.loads((MODEL / f'gacha_{name}.json').read_text(encoding='utf-8'))


def scenario(days, daily_points, arena_rank, world_rank):
    book = table('world')
    world = book['editions'][str(book['edition'])]
    threshold = table('catalog')['RARITY']['SSR']['shardToUnlock']
    daily_tickets = sum(box['resources'].get('limited_ticket', 0) for box in table('captain')['chests'] if daily_points >= box['points'])
    arena_tickets = next((tier['limited_ticket'] for tier in table('market')['ladder_rewards']
                          if arena_rank and (not tier['max_rank'] or arena_rank <= tier['max_rank'])), 0)
    external = days * (daily_tickets + arena_tickets)
    draws, boxes, guaranteed = external, [], next((tier['shards'] for tier in world['tiers'] if 0 < world_rank <= tier['through']), 0)
    for box in world['chests']:
        if box['points'] <= draws:
            boxes.append(box['points'])
            draws += box['tickets']
            guaranteed += box['shards']
    percent = world['shard_percent']
    weights = [comb(draws, count) * percent ** count * (100 - percent) ** (draws - count) for count in range(draws + 1)]
    total = 100 ** draws
    assert sum(weights) == total
    def percentile(quantile):
        cumulative = 0
        for count, weight in enumerate(weights):
            cumulative += weight
            if cumulative * 100 >= total * quantile:
                return guaranteed + count
    chance = Fraction(sum(weights[max(0, threshold - guaranteed):]), total)
    return dict(days=days, daily_points=daily_points, arena_rank=arena_rank, world_rank=world_rank,
                external_tickets=external, draws=draws, boxes=boxes, guaranteed=guaranteed,
                mean=float(guaranteed + Fraction(draws * percent, 100)),
                percentiles=[percentile(quantile) for quantile in (5, 50, 95)],
                probability_of_unlock=float(chance))


if __name__ == '__main__':
    cases = [(7, 100, 1, 1), (7, 100, 2, 2), (7, 100, 20, 20), (7, 100, 101, 21),
             (7, 75, 101, 21), (7, 75, 0, 21), (5, 100, 1, 1), (21, 100, 101, 21)]
    print(json.dumps([scenario(*case) for case in cases], indent=2))
