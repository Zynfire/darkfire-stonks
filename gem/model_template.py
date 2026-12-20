import numpy as np
class Model:
    def __init__(self):
        self.fitted_on = None
    def weights(self, view, w_now):
        # example: equal weight across stocks that have a price today
        ok = np.isfinite(view.close[-1])
        return ok / max(ok.sum(), 1)
