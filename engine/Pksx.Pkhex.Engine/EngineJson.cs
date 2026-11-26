using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;

namespace Pksx.Pkhex.Engine;

internal static class EngineJson
{
    public static string Serialize<T>(T value, JsonTypeInfo<T> typeInfo) =>
        JsonSerializer.Serialize(value, typeInfo);
}

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(EngineResult<object>))]
[JsonSerializable(typeof(EngineResult<bool>))]
[JsonSerializable(typeof(EngineResult<EngineVersion>))]
[JsonSerializable(typeof(EngineResult<SaveSummary>))]
[JsonSerializable(typeof(EngineResult<SaveCardSummary>))]
[JsonSerializable(typeof(EngineResult<PartySlotSummary>))]
[JsonSerializable(typeof(EngineResult<BoxSlotSummary>))]
[JsonSerializable(typeof(EngineResult<SaveWorkspace>))]
[JsonSerializable(typeof(EngineResult<SerializedSave>))]
[JsonSerializable(typeof(EngineResult<SlotOperationResult>))]
[JsonSerializable(typeof(EngineResult<StoredPokemonImportResult>))]
[JsonSerializable(typeof(EngineResult<PokemonEditOperationResult>))]
[JsonSerializable(typeof(EngineResult<SaveFileEditOperationResult>))]
[JsonSerializable(typeof(EngineResult<SaveFileInventoryCatalogue>))]
[JsonSerializable(typeof(EngineResult<PokemonSpeciesFormEditProjection>))]
[JsonSerializable(typeof(EngineResult<PokemonCreationCatalogue>))]
[JsonSerializable(typeof(EngineResult<PokemonCreationResult>))]
[JsonSerializable(typeof(EngineResult<LegalityReport>))]
[JsonSerializable(typeof(EngineResult<SaveFileSearchProjection>))]
[JsonSerializable(typeof(EngineResult<PokemonActionPreview>))]
[JsonSerializable(typeof(EngineResult<AutoLegalPreview>))]
[JsonSerializable(typeof(EngineResult<PokemonActionResult>))]
[JsonSerializable(typeof(EngineResult<StoredPokemonActionResult>))]
[JsonSerializable(typeof(EngineResult<PreservationPayloadResult>))]
[JsonSerializable(typeof(EngineResult<PreservedPokemonResult>))]
[JsonSerializable(typeof(EngineResult<OutgoingLinkTradeResult>))]
[JsonSerializable(typeof(EngineResult<LinkTradePartnerPokemonResult>))]
[JsonSerializable(typeof(OutgoingLinkTradeRequest))]
[JsonSerializable(typeof(SlotOperationRequest))]
[JsonSerializable(typeof(StoredPokemonImportRequest))]
[JsonSerializable(typeof(PokemonEditOperationRequest))]
[JsonSerializable(typeof(PokemonEditPreviewValidationRequest))]
[JsonSerializable(typeof(SaveFileEditOperationRequest))]
[JsonSerializable(typeof(PokemonActionRequest))]
[JsonSerializable(typeof(StoredPokemonActionRequest))]
[JsonSerializable(typeof(PokemonSpeciesFormPreviewRequest))]
[JsonSerializable(typeof(PokemonCreationRequest))]
[JsonSerializable(typeof(SaveSlotRef))]
[JsonSerializable(typeof(EngineResult<List<PartySlotSummary>>))]
[JsonSerializable(typeof(EngineResult<List<BoxSlotSummary>>))]
internal sealed partial class EngineJsonContext : JsonSerializerContext;
