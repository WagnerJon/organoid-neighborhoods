"""Analytical regression checks for the cell shape descriptor."""
import math
import unittest
from harmonics import describe, KEYS

def surface(deformation, scale=1, angle=0, center=(0, 0, 0)):
    points = []
    for i in range(600):
        z = 1 - 2*(i + .5)/600
        phi = i*math.pi*(3 - math.sqrt(5))
        ring = math.sqrt(1 - z*z)
        x, y = ring*math.cos(phi), ring*math.sin(phi)
        radius = scale*(1 + deformation*(3*z*z - 1)/2)
        rotated = (math.cos(angle)*x + math.sin(angle)*z, y,
                   -math.sin(angle)*x + math.cos(angle)*z)
        points.append([radius*u + offset for u, offset in zip(rotated, center)])
    return dict(id='analytical surface', center=center, surface=points)

class HarmonicTests(unittest.TestCase):
    def test_sphere(self):
        self.assertLess(max(describe(surface(0)).values()), 1e-12)

    def test_quadrupole(self):
        amplitudes = describe(surface(.2))
        self.assertAlmostEqual(amplitudes[KEYS[1]], .2/math.sqrt(5), delta=.0002)
        self.assertLess(max(amplitudes[KEYS[0]], amplitudes[KEYS[2]]), 1e-5)

    def test_similarity_transforms(self):
        base = describe(surface(.2))
        moved = describe(surface(.2, scale=7, angle=.64, center=(9, 1, 2)))
        for key in KEYS:
            self.assertAlmostEqual(base[key], moved[key], places=10)
