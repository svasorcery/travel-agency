using ErrorOr;

namespace Travel.Modules.Trips.Core;

public sealed record TripExpenseEstimatesInput(string? Meals = null, string? Transfers = null)
{
    public override string ToString() => nameof(TripExpenseEstimatesInput);
}

public sealed record TripExpenseEstimates
{
    public PlanningMoney? Meals { get; }
    public PlanningMoney? Transfers { get; }
    public bool HasAmounts => Meals is not null || Transfers is not null;
    public long MinorUnits => (Meals?.MinorUnits ?? 0) + (Transfers?.MinorUnits ?? 0);

    private TripExpenseEstimates(PlanningMoney? meals, PlanningMoney? transfers) =>
        (Meals, Transfers) = (meals, transfers);

    public static ErrorOr<TripExpenseEstimates> Create(
        TripExpenseEstimatesInput? input,
        string currency
    )
    {
        PlanningMoney? meals = null;
        PlanningMoney? transfers = null;
        if (input?.Meals is { } mealAmount)
        {
            var parsed = PlanningMoney.Create(mealAmount, currency);
            if (parsed.IsError)
                return parsed.Errors;
            meals = parsed.Value;
        }
        if (input?.Transfers is { } transferAmount)
        {
            var parsed = PlanningMoney.Create(transferAmount, currency);
            if (parsed.IsError)
                return parsed.Errors;
            transfers = parsed.Value;
        }
        return new TripExpenseEstimates(meals, transfers);
    }

    public TripExpenseEstimatesInput ToInput() => new(Meals?.Amount, Transfers?.Amount);

    public override string ToString() => nameof(TripExpenseEstimates);
}
