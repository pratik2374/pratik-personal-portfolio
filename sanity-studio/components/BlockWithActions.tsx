import {Box, Button, Card, Flex} from '@sanity/ui'
import {EditIcon} from '@sanity/icons/Edit'
import {TrashIcon} from '@sanity/icons/Trash'
import type {BlockProps} from 'sanity'

/**
 * Wraps image/code blocks inside the Portable Text editor with an always-visible
 * Edit / Delete toolbar, so removing a block no longer means "select it, then
 * press Backspace". Delete is undoable with Ctrl/Cmd+Z like any other edit.
 */
export function BlockWithActions(props: BlockProps) {
  const {onOpen, onRemove, readOnly, schemaType} = props
  const label = schemaType.title || schemaType.name

  return (
    <Box style={{position: 'relative'}}>
      {props.renderDefault(props)}
      {!readOnly && (
        <Card
          radius={2}
          shadow={1}
          padding={1}
          style={{position: 'absolute', top: 6, right: 40, zIndex: 2}}
          contentEditable={false}
        >
          <Flex gap={1}>
            <Button
              icon={EditIcon}
              mode="bleed"
              fontSize={1}
              padding={2}
              aria-label={`Edit ${label}`}
              title={`Edit ${label.toLowerCase()}`}
              onClick={(e) => {
                e.stopPropagation()
                onOpen()
              }}
            />
            <Button
              icon={TrashIcon}
              mode="bleed"
              tone="critical"
              fontSize={1}
              padding={2}
              aria-label={`Delete ${label}`}
              title={`Delete ${label.toLowerCase()} (Ctrl/Cmd+Z to undo)`}
              onClick={(e) => {
                e.stopPropagation()
                onRemove()
              }}
            />
          </Flex>
        </Card>
      )}
    </Box>
  )
}
