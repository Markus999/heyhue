interface ResourceIdButtonProps {
  resource: string
  id: string
  onRequestApiSandbox: (input: { resource: string; id?: string }) => void
}

export function ResourceIdButton({ resource, id, onRequestApiSandbox }: ResourceIdButtonProps) {
  return (
    <button
      type="button"
      className="resource-id-button"
      data-resource-id={id}
      aria-label={`Inspect ${resource} in API Sandbox`}
      onClick={(e) => {
        e.stopPropagation()
        onRequestApiSandbox({ resource, id })
      }}
    >
      source
    </button>
  )
}
